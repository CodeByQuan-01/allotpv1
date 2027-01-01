import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db, schema, resolvePricing } from "@allotp/db";
import { dispatchSmmOrder, orderCostMicroUsd, SmDispatchError } from "@allotp/providers";
import { eq, desc, and } from "drizzle-orm";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { getOrCreateWallet } from "@/lib/wallet";

/** P2-5: validate uuid-shaped inputs before they reach a uuid column. */
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/smm-orders — the user's SMM order history.
 *
 * ANONYMIZATION (docs §1): never returns provider names (JAP / MoreThanPanel),
 * upstream rates, or landed costs. Only customer-facing fields.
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
      id: schema.smmOrders.id,
      status: schema.smmOrders.status,
      metric: schema.smmOrders.metric,
      serviceName: schema.smmServices.serviceName,
      link: schema.smmOrders.link,
      quantity: schema.smmOrders.quantity,
      startCount: schema.smmOrders.startCount,
      remains: schema.smmOrders.remains,
      chargedKobo: schema.smmOrders.chargedKobo,
      refundedKobo: schema.smmOrders.refundedKobo,
      reasonCode: schema.smmOrders.reasonCode,
      createdAt: schema.smmOrders.createdAt,
      updatedAt: schema.smmOrders.updatedAt,
    })
    .from(schema.smmOrders)
    .leftJoin(
      schema.smmServices,
      eq(schema.smmOrders.smmServiceId, schema.smmServices.id),
    )
    .where(eq(schema.smmOrders.userId, session.user.id))
    .orderBy(desc(schema.smmOrders.createdAt))
    .limit(limit);

  return NextResponse.json({
    orders: rows.map((o) => {
      const quantity = o.quantity as bigint;
      const chargedKobo = o.chargedKobo as bigint;
      const remains = o.remains as bigint | null;
      // Released orders return the hold to the wallet in full; expose that
      // as the refunded amount so the UI can show "Refund ₦X" (legacy rows
      // created before releaseSmHold wrote refundedKobo still read correctly).
      const refundedKobo =
        o.refundedKobo != null
          ? (o.refundedKobo as bigint)
          : o.status === "released"
            ? chargedKobo
            : null;
      // Delivered = ordered quantity minus what the panel reports remaining.
      let delivered: bigint | null = null;
      if (remains != null) {
        delivered = quantity - remains;
        if (delivered < 0n) delivered = 0n;
        if (delivered > quantity) delivered = quantity;
      }
      return {
        id: o.id,
        status: o.status,
        metric: o.metric,
        serviceName: o.serviceName ?? null,
        link: o.link,
        quantity: quantity.toString(),
        startCount: o.startCount != null ? (o.startCount as bigint).toString() : null,
        remains: remains != null ? remains.toString() : null,
        delivered: delivered != null ? delivered.toString() : null,
        chargedKobo: chargedKobo.toString(),
        refundedKobo: refundedKobo != null ? refundedKobo.toString() : null,
        reasonCode: o.reasonCode,
        createdAt: o.createdAt.toISOString(),
        updatedAt: o.updatedAt.toISOString(),
      };
    }),
  });
}

/**
 * POST /api/smm-orders — create + dispatch an SMM order.
 *
 * Flow: auth → emailVerified → rate limit → resolve curated service →
 * pricing (BigInt) → dispatchSmmOrder (validates link + overlap, holds,
 * SMM-A → SMM-B waterfall).
 *
 * Body: { smmServiceId: string (uuid), link: string, quantity: number }
 */
export async function POST(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!session.user.emailVerified) {
    return NextResponse.json(
      { error: "Email not verified. Check your inbox for the verification link." },
      { status: 403 },
    );
  }

  const ip = clientIp(req.headers);
  const perUser = rateLimit(`smm-orders:user:${session.user.id}`, 10);
  const perIp = rateLimit(`smm-orders:ip:${ip}`, 30);
  if (!perUser.ok || !perIp.ok) {
    return NextResponse.json(
      { error: "Too many requests. Slow down." },
      { status: 429, headers: { "Retry-After": String(Math.max(perUser.retryAfterSec, perIp.retryAfterSec)) } },
    );
  }

  let body: { smmServiceId?: string; link?: string; quantity?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { smmServiceId, link } = body;
  const quantity = Math.floor(Number(body.quantity ?? 0));
  if (!smmServiceId || !link || !Number.isFinite(quantity) || quantity <= 0) {
    return NextResponse.json(
      { error: "smmServiceId, link, and a positive quantity are required" },
      { status: 400 },
    );
  }
  // P2-5: user input went straight into a uuid column compare — an invalid
  // UUID made Postgres raise 22P02 → 500. Reject with a clean 400 first.
  if (!UUID_RE.test(smmServiceId)) {
    return NextResponse.json(
      { error: "smmServiceId must be a valid UUID" },
      { status: 400 },
    );
  }

  // Resolve the curated service (v1: Default type only, active).
  const [service] = await db
    .select()
    .from(schema.smmServices)
    .where(
      and(
        eq(schema.smmServices.id, smmServiceId),
        eq(schema.smmServices.isActive, true),
        eq(schema.smmServices.type, "Default"),
      ),
    )
    .limit(1);
  if (!service) {
    return NextResponse.json({ error: "Unknown service" }, { status: 404 });
  }
  // Validate quantity against the curated service bounds BEFORE pricing or
  // dispatch — otherwise the hold is placed, upstream rejects the quantity,
  // and an unnecessary 'released' order row is left behind.
  if (
    (service.min != null && quantity < service.min) ||
    (service.max != null && quantity > service.max)
  ) {
    return NextResponse.json(
      { error: "Quantity out of range for this service" },
      { status: 400 },
    );
  }
  if (service.japServiceId == null || service.moreThanPanelServiceId == null) {
    // Not fully curated across both panels — can't dispatch with failover.
    return NextResponse.json(
      { error: "Service not available for ordering yet" },
      { status: 422 },
    );
  }

  // Tier: refill-enabled / high-retention services price as premium (docs §4.5).
  const tier = service.refill ? "premium" : ("standard" as const);
  const rateMicroUsd = (service.rateMicroUsd as bigint) ?? 0n;
  const costMicroUsd = orderCostMicroUsd(rateMicroUsd, BigInt(quantity));

  let pricing;
  try {
    pricing = await resolvePricing({
      category: "smm",
      tier,
      upstreamCostMicroUsd: costMicroUsd,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("price_guard_exceeded")) {
      return NextResponse.json({ error: "price_guard_exceeded" }, { status: 422 });
    }
    console.error("[smm-orders] pricing failed:", e);
    return NextResponse.json({ error: "Pricing unavailable" }, { status: 503 });
  }

  const wallet = await getOrCreateWallet(session.user.id);

  try {
    const result = await dispatchSmmOrder({
      userId: session.user.id,
      walletId: wallet.id,
      metric: service.metric,
      smmServiceId: service.id, // BACKEND-ISSUES #10 — persist for serviceName
      link,
      quantity,
      japServiceId: service.japServiceId,
      moreThanPanelServiceId: service.moreThanPanelServiceId,
      japRateMicroUsd: rateMicroUsd,
      moreThanPanelRateMicroUsd: rateMicroUsd,
      fxRateMicroNgN: pricing.fxRateMicroNgN,
      spreadBps: pricing.spreadBps,
      pricingTier: pricing.pricingTier,
      pricingRuleId: pricing.pricingRuleId,
      flatFeeKobo: pricing.flatFeeKobo,
      markupBps: pricing.markupBps,
    });

    return NextResponse.json({
      orderId: result.orderId,
      status: "pending",
      chargedKobo: result.chargedKobo,
    });
  } catch (e) {
    // P2-18: duplicate caught by the advisory-locked re-check inside the hold
    // transaction (concurrent same-scope order) — clean 409, typed error.
    if (e instanceof SmDispatchError && e.type === "duplicate_in_flight") {
      return NextResponse.json({ error: "Duplicate order in progress" }, { status: 409 });
    }
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.toLowerCase().includes("invalid link") || msg.toLowerCase().includes("link validation")) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    if (msg.toLowerCase().includes("active order already exists")) {
      return NextResponse.json({ error: "An active order already exists for this link + metric" }, { status: 409 });
    }
    if (msg.includes("Insufficient wallet balance")) {
      return NextResponse.json({ error: "Insufficient wallet balance" }, { status: 402 });
    }
    if (msg.includes("Quantity less than minimal") || msg.includes("Quantity more than maximum")) {
      return NextResponse.json({ error: "Quantity out of range for this service" }, { status: 400 });
    }
    console.error("[smm-orders] dispatch failed:", e);
    return NextResponse.json({ error: "Order failed" }, { status: 500 });
  }
}
