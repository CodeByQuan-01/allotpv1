import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db, schema, resolvePricing } from "@allotp/db";
import { ProviderError } from "@allotp/providers";
import { eq, and } from "drizzle-orm";
import { rateLimit } from "@/lib/rate-limit";
import {
  findRentalProduct,
  rentalProvider,
  rentalTierFor,
  holdExtension,
  markExtensionPending,
  captureExtension,
  releaseExtensionHold,
  markRentalNeedsReconcile,
  isPreActivationFailure,
  isUncertainFailure,
  serializeRental,
  CENT_TO_MICRO_USD,
} from "../../_shared";

/**
 * POST /api/rentals/[id]/extend — extend an ACTIVE extendable rental.
 *
 * docs/05: extensions are prepaid, explicit user action only (never
 * /rental/auto_extend). Re-priced at extension time with the LIVE FX +
 * active pricing_rules tier row — never the original purchase snapshot.
 *
 * Ledger: hold → upstream extend → capture. Definite upstream failure →
 * release. Timeout/uncertainty → needs_reconcile flag (hold kept; the worker
 * reconciles via /rental/info so a stranded hold can never leak).
 *
 * Body: { days: number }
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const perUser = rateLimit(`rentals-extend:user:${session.user.id}`, 10);
  if (!perUser.ok) {
    return NextResponse.json(
      { error: "Too many requests. Slow down." },
      { status: 429, headers: { "Retry-After": String(perUser.retryAfterSec) } },
    );
  }

  const { id } = await params;
  const UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!UUID_RE.test(id ?? "")) {
    return NextResponse.json({ error: "Rental not found" }, { status: 404 });
  }

  let body: { days?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const days = Number(body.days);
  if (!Number.isInteger(days) || days <= 0 || days > 365) {
    return NextResponse.json(
      { error: "days must be a positive integer" },
      { status: 400 },
    );
  }

  const [rental] = await db
    .select()
    .from(schema.rentals)
    .where(and(eq(schema.rentals.id, id), eq(schema.rentals.userId, session.user.id)))
    .limit(1);

  if (!rental) {
    return NextResponse.json({ error: "Rental not found" }, { status: 404 });
  }
  if (rental.status !== "active" || !rental.upstreamOrderId) {
    return NextResponse.json(
      { error: "Only active rentals can be extended" },
      { status: 409 },
    );
  }
  if (!rental.expiresAt || rental.expiresAt.getTime() <= Date.now()) {
    return NextResponse.json(
      { error: "This rental has expired" },
      { status: 409 },
    );
  }

  // --- Product must be extendable (type === 1) with extend pricing ---
  let product;
  try {
    product = await findRentalProduct(rental.productId);
  } catch (e) {
    console.error("[rentals/extend] catalog fetch failed:", e);
    return NextResponse.json({ error: "Rental catalog unavailable" }, { status: 503 });
  }
  if (!product || product.type !== 1) {
    return NextResponse.json(
      { error: "This rental cannot be extended" },
      { status: 409 },
    );
  }

  let costMinor: number;
  try {
    const pricingMaps = await rentalProvider.getRentalPricing(product.id);
    const usd = pricingMaps.extendUsd[String(days)];
    if (usd === undefined) {
      return NextResponse.json(
        { error: "Invalid extension duration for this product" },
        { status: 422 },
      );
    }
    costMinor = pricingMaps.extendMinor[String(days)];
  } catch (e) {
    if (e instanceof ProviderError && e.type === "PRICE_NOT_FOUND") {
      return NextResponse.json(
        { error: "Invalid extension duration for this product" },
        { status: 422 },
      );
    }
    console.error("[rentals/extend] pricing fetch failed:", e);
    return NextResponse.json({ error: "Pricing unavailable" }, { status: 503 });
  }

  // --- Re-price with CURRENT rules (docs/05: never reuse purchase snapshot) ---
  let pricing;
  try {
    pricing = await resolvePricing({
      category: "rental",
      tier: rentalTierFor(product.type, rental.days + days),
      upstreamCostMicroUsd: BigInt(costMinor) * CENT_TO_MICRO_USD,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("price_guard_exceeded")) {
      return NextResponse.json({ error: "price_guard_exceeded" }, { status: 422 });
    }
    console.error("[rentals/extend] pricing failed:", e);
    return NextResponse.json({ error: "Pricing unavailable" }, { status: 503 });
  }

  // --- Hold (rental stays active; money available → held) ---
  const held = await holdExtension({
    userId: session.user.id,
    amountKobo: pricing.chargedKobo,
  });
  if (!held) {
    return NextResponse.json({ error: "Insufficient wallet balance" }, { status: 402 });
  }
  // Record in-flight intent so the worker can reconcile a timed-out
  // upstream call without guessing amounts.
  await markExtensionPending({
    rentalId: rental.id,
    days,
    amountKobo: pricing.chargedKobo,
  });

  // --- Upstream extend ---
  try {
    const result = await rentalProvider.extendRental(rental.upstreamOrderId, days);

    const captured = await captureExtension({
      rentalId: rental.id,
      days,
      newExpiresAt: result.expiresAt,
      amountKobo: pricing.chargedKobo,
    });

    if (captured === "race") {
      // Upstream extended but the local row moved on (concurrent cancel/
      // expiry) — money is held; flag for reconciliation, never guess.
      await markRentalNeedsReconcile(rental.id);
    }

    const [row] = await db.select().from(schema.rentals).where(eq(schema.rentals.id, rental.id));
    return NextResponse.json({ rental: serializeRental(row) });
  } catch (e) {
    if (isPreActivationFailure(e)) {
      // Definite rejection — release the hold, rental untouched.
      await releaseExtensionHold({
        userId: session.user.id,
        rentalId: rental.id,
        amountKobo: pricing.chargedKobo,
      });
      if (e instanceof ProviderError && e.type === "BALANCE_ERROR") {
        return NextResponse.json({ error: "Provider rejected the extension" }, { status: 402 });
      }
      return NextResponse.json({ error: "Extension failed" }, { status: 502 });
    }

    if (isUncertainFailure(e)) {
      // Upstream may have extended — keep the hold, flag; worker reconciles
      // via /rental/info (upstream expiry wins; hold released or captured).
      await markRentalNeedsReconcile(rental.id, "extend_timeout");
      const [row] = await db.select().from(schema.rentals).where(eq(schema.rentals.id, rental.id));
      return NextResponse.json(
        { rental: serializeRental(row), pendingReconcile: true },
        { status: 202 },
      );
    }

    console.error("[rentals/extend] dispatch failed:", e);
    await releaseExtensionHold({
      userId: session.user.id,
      rentalId: rental.id,
      amountKobo: pricing.chargedKobo,
    });
    return NextResponse.json({ error: "Extension failed" }, { status: 500 });
  }
}