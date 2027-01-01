import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db, schema, resolvePricing } from "@allotp/db";
import { rentalCostMinor, ProviderError } from "@allotp/providers";
import { eq, and, desc } from "drizzle-orm";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { getOrCreateWallet } from "@/lib/wallet";
import {
  findRentalProduct,
  rentalProvider,
  rentalTierFor,
  createRentalWithHold,
  finalizeRentalPurchase,
  releaseRentalPurchase,
  markRentalNeedsReconcile,
  isPreActivationFailure,
  isUncertainFailure,
  serializeRental,
  CENT_TO_MICRO_USD,
} from "./_shared";

/**
 * GET /api/rentals — the user's rental history (newest first).
 *
 * ANONYMIZATION (docs §1): never returns provider names, rental codes
 * (upstream ids), or landed/upstream costs. Money is integer-kobo strings.
 */
export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // M-2 pattern: Number("abc") → NaN silently flowed into .limit(); validate.
  const rawLimit = Number(req.nextUrl.searchParams.get("limit") ?? 50);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 100)
      : 50;

  const rows = await db
    .select()
    .from(schema.rentals)
    .where(eq(schema.rentals.userId, session.user.id))
    .orderBy(desc(schema.rentals.createdAt))
    .limit(limit);

  return NextResponse.json({
    rentals: rows.map(serializeRental),
  });
}

/**
 * POST /api/rentals — purchase a long-term rental number.
 *
 * Flow: auth → emailVerified gate → rate limit → validate product/duration/
 * service → resolve pricing (BigInt, rental tier rule) → idempotency replay
 * check → wallet hold + rental row (one transaction, FOR UPDATE) → dispatch
 * purchase (SMSPool Idempotency-Key = rental row UUID) → capture on success /
 * release on pre-activation failure / needs_reconcile on uncertainty.
 *
 * NOTE (decision): no Turnstile on rental purchase — session + rate limit
 * only (docs task default). Idempotency-Key header (or body.idempotencyKey)
 * gives exact-once purchase semantics: replays return the original rental.
 *
 * Body: { productId: string, days: number, serviceId?: string, idempotencyKey?: string }
 */
export async function POST(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Docs §5: require verified email before purchases.
  if (!session.user.emailVerified) {
    return NextResponse.json(
      { error: "Email not verified. Check your inbox for the verification link." },
      { status: 403 },
    );
  }

  const ip = clientIp(req.headers);
  const perUser = rateLimit(`rentals:user:${session.user.id}`, 5);
  const perIp = rateLimit(`rentals:ip:${ip}`, 15);
  if (!perUser.ok || !perIp.ok) {
    return NextResponse.json(
      { error: "Too many requests. Slow down." },
      { status: 429, headers: { "Retry-After": String(Math.max(perUser.retryAfterSec, perIp.retryAfterSec)) } },
    );
  }

  let body: { productId?: string; days?: number; serviceId?: string; idempotencyKey?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const productId = body.productId?.trim();
  if (!productId || productId.length > 64) {
    return NextResponse.json({ error: "productId is required" }, { status: 400 });
  }

  const days = Number(body.days);
  if (!Number.isInteger(days) || days <= 0 || days > 365) {
    return NextResponse.json(
      { error: "days must be a positive integer" },
      { status: 400 },
    );
  }

  // Idempotency key: header wins; body accepted for convenience.
  const idempotencyKey =
    (req.headers.get("idempotency-key") ?? body.idempotencyKey ?? "").trim() || null;
  if (idempotencyKey && (idempotencyKey.length > 128 || !/^[\x21-\x7e]+$/.test(idempotencyKey))) {
    return NextResponse.json(
      { error: "Idempotency-Key must be 1-128 printable ASCII characters" },
      { status: 400 },
    );
  }

  // --- Resolve the catalog product (60s cached) ---
  let product;
  try {
    product = await findRentalProduct(productId);
  } catch (e) {
    console.error("[rentals] catalog fetch failed:", e);
    return NextResponse.json({ error: "Rental catalog unavailable" }, { status: 503 });
  }
  if (!product) {
    return NextResponse.json({ error: "Unknown rental product" }, { status: 404 });
  }

  // --- Validate duration against the product pricing map ---
  if (product.pricingUsd[String(days)] === undefined) {
    return NextResponse.json(
      { error: "Invalid duration for this product" },
      { status: 422 },
    );
  }

  // --- Validate service selection (single-service products auto-pick) ---
  let serviceId: string | null = null;
  let serviceName: string | null = null;
  try {
    if (product.singleService) {
      serviceId = String(product.singleService.id);
      serviceName = product.singleService.name;
      // An explicit serviceId must match the single service when sent.
      if (body.serviceId && String(body.serviceId) !== serviceId) {
        return NextResponse.json(
          { error: "This rental product serves one app only" },
          { status: 400 },
        );
      }
    } else {
      if (!body.serviceId) {
        return NextResponse.json(
          { error: "serviceId is required for multi-service products" },
          { status: 400 },
        );
      }
      const services = await rentalProvider.getRentalServices(product.id);
      const match = services.find((s) => s.id === String(body.serviceId));
      if (!match) {
        return NextResponse.json(
          { error: "Service not available for this rental product" },
          { status: 400 },
        );
      }
      serviceId = match.id;
      serviceName = match.name;
    }
  } catch (e) {
    console.error("[rentals] services fetch failed:", e);
    return NextResponse.json({ error: "Rental catalog unavailable" }, { status: 503 });
  }

  // --- Upstream cost (integer USD cents) → pricing snapshot (pure BigInt) ---
  let costMinor: number;
  try {
    costMinor = rentalCostMinor(product.pricingUsd, days);
  } catch (e) {
    if (e instanceof ProviderError && e.type === "PRICE_NOT_FOUND") {
      return NextResponse.json({ error: "Invalid duration for this product" }, { status: 422 });
    }
    console.error("[rentals] cost parse failed:", e);
    return NextResponse.json({ error: "Pricing unavailable" }, { status: 503 });
  }

  let pricing;
  try {
    pricing = await resolvePricing({
      category: "rental",
      tier: rentalTierFor(product.type, days),
      upstreamCostMicroUsd: BigInt(costMinor) * CENT_TO_MICRO_USD,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("price_guard_exceeded")) {
      return NextResponse.json({ error: "price_guard_exceeded" }, { status: 422 });
    }
    console.error("[rentals] pricing failed:", e);
    return NextResponse.json({ error: "Pricing unavailable" }, { status: 503 });
  }

  // --- Idempotency replay: same (user, key) → original rental, no re-buy ---
  if (idempotencyKey) {
    const [existing] = await db
      .select()
      .from(schema.rentals)
      .where(
        and(
          eq(schema.rentals.userId, session.user.id),
          eq(schema.rentals.idempotencyKey, idempotencyKey),
        ),
      )
      .limit(1);
    if (existing) {
      return NextResponse.json({
        rental: serializeRental(existing),
        replayed: true,
      });
    }
  }

  const wallet = await getOrCreateWallet(session.user.id);

  // --- Hold + rental row (single transaction, wallet FOR UPDATE) ---
  let rentalId: string;
  try {
    const result = await createRentalWithHold({
      userId: session.user.id,
      product,
      days,
      serviceId,
      serviceName,
      costMinor,
      pricing,
      idempotencyKey,
    });
    rentalId = result.rentalId;
    if (result.replay) {
      const [existing] = await db
        .select()
        .from(schema.rentals)
        .where(eq(schema.rentals.id, rentalId));
      return NextResponse.json({ rental: serializeRental(existing), replayed: true });
    }
  } catch (e) {
    if (e instanceof ProviderError && e.type === "BALANCE_ERROR") {
      return NextResponse.json({ error: "Insufficient wallet balance" }, { status: 402 });
    }
    console.error("[rentals] hold failed:", e);
    return NextResponse.json({ error: "Purchase failed" }, { status: 500 });
  }

  // --- Dispatch purchase (Idempotency-Key = rental row UUID; 24h replay) ---
  try {
    const purchase = await rentalProvider.purchaseRental({
      id: product.id,
      days,
      ...(serviceId !== null ? { serviceId } : {}),
      idempotencyKey: rentalId,
    });

    const finalized = await finalizeRentalPurchase({
      rentalId,
      rentalCode: purchase.rentalCode,
      phoneNumber: purchase.phoneNumber,
      expiresAt: purchase.expiresAt,
      chargedKobo: pricing.chargedKobo,
    });

    if (finalized === "race") {
      // A concurrent path (worker retry) already finalized — serve current state.
      const [row] = await db.select().from(schema.rentals).where(eq(schema.rentals.id, rentalId));
      return NextResponse.json({ rental: serializeRental(row), replayed: true });
    }

    // Do NOT return provider / rental_code — anonymization (docs §1).
    return NextResponse.json({
      rentalId,
      status: "active",
      chargedKobo: pricing.chargedKobo.toString(),
      expiresAt: purchase.expiresAt.toISOString(),
    });
  } catch (e) {
    if (isPreActivationFailure(e)) {
      // Definitely NOT provisioned — release the hold, mark cancelled.
      const reasonCode =
        e instanceof ProviderError && e.type === "OUT_OF_STOCK"
          ? "out_of_stock"
          : "provider_error";
      await releaseRentalPurchase({
        rentalId,
        chargedKobo: pricing.chargedKobo,
        reasonCode,
      });
      if (e instanceof ProviderError && e.type === "OUT_OF_STOCK") {
        return NextResponse.json(
          { error: "No numbers available right now", rentalId, status: "cancelled" },
          { status: 503 },
        );
      }
      if (e instanceof ProviderError && e.type === "BALANCE_ERROR") {
        return NextResponse.json(
          { error: "Insufficient wallet balance", rentalId, status: "cancelled" },
          { status: 402 },
        );
      }
      return NextResponse.json(
        { error: "Purchase failed", rentalId, status: "cancelled" },
        { status: 502 },
      );
    }

    if (isUncertainFailure(e)) {
      // May have been provisioned upstream — keep the hold, flag for the
      // worker (it retries with the SAME idempotency key within 24h).
      await markRentalNeedsReconcile(rentalId);
      return NextResponse.json(
        {
          rentalId,
          status: "pending",
          pendingReconcile: true,
          chargedKobo: pricing.chargedKobo.toString(),
        },
        { status: 202 },
      );
    }

    console.error("[rentals] dispatch failed:", e);
    await releaseRentalPurchase({
      rentalId,
      chargedKobo: pricing.chargedKobo,
      reasonCode: "provider_error",
    });
    return NextResponse.json(
      { error: "Purchase failed", rentalId, status: "cancelled" },
      { status: 500 },
    );
  }
}