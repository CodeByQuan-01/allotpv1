import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db, schema, resolvePricing } from "@allotp/db";
import { dispatchOtpOrder } from "@allotp/providers";
import { eq, desc, and } from "drizzle-orm";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { getOrCreateWallet } from "@/lib/wallet";

// 1 cent = 10_000 micro-USD (1 USD = 1_000_000 micro-USD)
const CENT_TO_MICRO_USD = 10_000n;

/**
 * Approximate provider hold window for a pending OTP number (docs/10 §4 asks
 * the /orders UI for a countdown). Providers differ slightly and none return
 * an exact expiry at purchase time, so this is a UX estimate anchored at
 * dispatch — the authoritative terminal transition (expired → auto-refund)
 * stays provider-driven in the poll-orders worker. Null when not pending.
 */
const OTP_ORDER_EXPIRY_MS = 20 * 60 * 1000;

/**
 * GET /api/orders — the user's OTP order history.
 *
 * ANONYMIZATION (docs §1): never returns provider names or upstream/landed
 * costs. Only what the customer is entitled to see: status, what they were
 * charged (kobo), the delivered code/number, and refund reason.
 */
export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // M-2: Number("abc") → NaN silently flowed into .limit(); validate first.
  const rawLimit = Number(req.nextUrl.searchParams.get("limit") ?? 50);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 200)
      : 50;

  const rows = await db
    .select({
      id: schema.orders.id,
      status: schema.orders.status,
      chargedKobo: schema.orders.chargedKobo,
      reasonCode: schema.orders.reasonCode,
      otpCode: schema.orders.otpCode,
      phoneNumber: schema.orders.phoneNumber,
      dispatchedAt: schema.orders.dispatchedAt,
      createdAt: schema.orders.createdAt,
      updatedAt: schema.orders.updatedAt,
    })
    .from(schema.orders)
    .where(eq(schema.orders.userId, session.user.id))
    .orderBy(desc(schema.orders.createdAt))
    .limit(limit);

  return NextResponse.json({
    orders: rows.map((o) => {
      const pending = o.status === "pending" || o.status === "canceling";
      const anchor = o.dispatchedAt ?? o.createdAt;
      return {
        id: o.id,
        status: o.status,
        chargedKobo: (o.chargedKobo as bigint).toString(),
        reasonCode: o.reasonCode,
        otpCode: o.otpCode,
        phoneNumber: o.phoneNumber,
        // UX countdown estimate for pending orders; null otherwise (see
        // OTP_ORDER_EXPIRY_MS). Terminal states are provider-driven.
        expiresAt: pending
          ? new Date(anchor.getTime() + OTP_ORDER_EXPIRY_MS).toISOString()
          : null,
        createdAt: o.createdAt.toISOString(),
        updatedAt: o.updatedAt.toISOString(),
      };
    }),
  });
}

/**
 * POST /api/orders — create + dispatch an OTP order.
 *
 * Flow: auth → emailVerified gate → rate limit → resolve catalog service →
 * resolve pricing (BigInt) → hold + waterfall dispatch (dispatchOtpOrder).
 *
 * Body: { serviceKey: string, country?: number, quantity?: number }
 */
export async function POST(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Docs §5: require verified email before orders.
  if (!session.user.emailVerified) {
    return NextResponse.json(
      { error: "Email not verified. Check your inbox for the verification link." },
      { status: 403 },
    );
  }

  // Docs §4.5: rate-limit /api/orders per user AND per IP.
  const ip = clientIp(req.headers);
  const perUser = rateLimit(`orders:user:${session.user.id}`, 10);
  const perIp = rateLimit(`orders:ip:${ip}`, 30);
  if (!perUser.ok || !perIp.ok) {
    return NextResponse.json(
      { error: "Too many requests. Slow down." },
      { status: 429, headers: { "Retry-After": String(Math.max(perUser.retryAfterSec, perIp.retryAfterSec)) } },
    );
  }

  let body: { serviceKey?: string; country?: number; quantity?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const serviceKey = body.serviceKey?.trim();
  if (!serviceKey) {
    return NextResponse.json({ error: "serviceKey is required" }, { status: 400 });
  }
  // M-2: NaN quantity used to flow into dispatch (500 + stranded hold before
  // the H-1 fix). Validate BEFORE any wallet hold is placed.
  const rawQuantity = Number(body.quantity ?? 1);
  if (!Number.isFinite(rawQuantity) || rawQuantity < 1) {
    return NextResponse.json(
      { error: "quantity must be a positive integer" },
      { status: 400 },
    );
  }
  const quantity = Math.min(Math.floor(rawQuantity), 20);

  // Resolve the curated catalog service.
  const [service] = await db
    .select()
    .from(schema.otpServices)
    .where(
      and(
        eq(schema.otpServices.serviceKey, serviceKey),
        eq(schema.otpServices.isActive, true),
      ),
    )
    .limit(1);
  if (!service) {
    return NextResponse.json({ error: "Unknown service" }, { status: 404 });
  }

  // Resolve pricing (pure BigInt; throws price_guard_exceeded if margin < 17%).
  let pricing;
  try {
    pricing = await resolvePricing({
      category: "otp",
      tier: service.tier as "standard" | "premium",
      upstreamCostMicroUsd: BigInt(service.upstreamCostCents) * CENT_TO_MICRO_USD,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("price_guard_exceeded")) {
      return NextResponse.json({ error: "price_guard_exceeded" }, { status: 422 });
    }
    console.error("[orders] pricing failed:", e);
    return NextResponse.json({ error: "Pricing unavailable" }, { status: 503 });
  }

  const wallet = await getOrCreateWallet(session.user.id);

  // Per-provider service IDs for the waterfall (skip tiers with no mapping).
  const servicesByProvider: Record<string, string> = {};
  if (service.herosmsServiceId) servicesByProvider.herosms = service.herosmsServiceId;
  if (service.tigersmsServiceId) servicesByProvider.tigersms = service.tigersmsServiceId;
  if (service.smspoolService) servicesByProvider.smspool = service.smspoolService;

  const fallbackService =
    service.herosmsServiceId ?? service.tigersmsServiceId ?? service.smspoolService ?? "";

  try {
    const result = await dispatchOtpOrder({
      userId: session.user.id,
      walletId: wallet.id,
      chargedKobo: pricing.chargedKobo,
      landedCostKobo: pricing.landedCostKobo,
      upstreamCostMinor: service.upstreamCostCents,
      upstreamCurrency: "usd",
      fxRateMicroNgN: pricing.fxRateMicroNgN,
      spreadBps: pricing.spreadBps,
      pricingTier: pricing.pricingTier,
      pricingRuleId: pricing.pricingRuleId,
      flatFeeKobo: pricing.flatFeeKobo,
      markupBps: pricing.markupBps,
      buyParams: {
        country: body.country ?? service.countryCode,
        service: fallbackService,
        servicesByProvider,
        quantity,
        maxPriceMinor: service.upstreamCostCents,
      },
    });

    // Do NOT return `provider` or upstream ids — anonymization (docs §1).
    return NextResponse.json({
      orderId: result.orderId,
      status: "pending",
      chargedKobo: pricing.chargedKobo.toString(),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("Insufficient wallet balance") || msg.includes("BALANCE_ERROR")) {
      return NextResponse.json({ error: "Insufficient wallet balance" }, { status: 402 });
    }
    if (msg.includes("NO_NUMBERS") || msg.includes("OUT_OF_STOCK")) {
      return NextResponse.json({ error: "No numbers available right now" }, { status: 503 });
    }
    console.error("[orders] dispatch failed:", e);
    return NextResponse.json({ error: "Order failed" }, { status: 500 });
  }
}
