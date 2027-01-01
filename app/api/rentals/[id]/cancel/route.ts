import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db, schema } from "@allotp/db";
import { refundEligibility, REFUND_ELIGIBLE_REASON, ProviderError } from "@allotp/providers";
import { eq, and, count } from "drizzle-orm";
import { rateLimit } from "@/lib/rate-limit";
import {
  rentalProvider,
  refundActiveRental,
  markRentalNeedsReconcile,
  serializeRental,
} from "../../_shared";

/**
 * POST /api/rentals/[id]/cancel — user_canceled refund path (docs/05
 * §Ledger & Billing Rules for Rentals).
 *
 * Eligibility is the pure refundEligibility() matrix against the PERSISTED
 * refund metadata snapshot: is_refundable === 1 AND days >= refund_min_days
 * AND within refund_within_hours of purchase AND zero SMS received.
 *
 * Ordering (no local credit until upstream confirms):
 *   1. eligibility check (local, cheap) → 409 with reason when ineligible
 *   2. upstream /rental/refund FIRST
 *   3. upstream success → atomic active→refunded transition + wallet refund
 *      (race-locked: a concurrent cancel/SMS/worker path can never
 *      double-credit)
 *   4. definite upstream rejection (4xx) → 409, nothing moves
 *   5. timeout/network/5xx → needs_reconcile flag + reason cancel_timeout,
 *      NO local credit until confirmed (never guess)
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const perUser = rateLimit(`rentals-cancel:user:${session.user.id}`, 10);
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
      { error: "Only active rentals can be canceled" },
      { status: 409 },
    );
  }

  // --- Eligibility: pure matrix against the persisted refund snapshot ---
  const [msgCount] = await db
    .select({ value: count() })
    .from(schema.rentalMessages)
    .where(eq(schema.rentalMessages.rentalId, rental.id));
  const smsReceivedCount = msgCount?.value ?? 0;

  const eligibility = refundEligibility({
    isRefundable: rental.isRefundable === 1 ? 1 : 0,
    refundWithinHours: rental.refundWithinHours,
    refundMinDays: rental.refundMinDays,
    // Total duration (base + extensions) for the min-days check.
    days: rental.days + rental.extendedDays,
    purchasedAt: rental.createdAt,
    smsReceivedCount,
    now: new Date(),
  });

  if (!eligibility.eligible || eligibility.reason !== REFUND_ELIGIBLE_REASON) {
    return NextResponse.json(
      { error: "This rental is no longer refundable", reason: eligibility.reason },
      { status: 409 },
    );
  }

  // Total the customer paid (purchase + extensions) — what we refund locally.
  const refundAmountKobo =
    (rental.chargedKobo as bigint) + (rental.extensionChargedKobo as bigint);

  // --- Upstream refund FIRST (no local credit until confirmed) ---
  try {
    const result = await rentalProvider.refundRental(rental.upstreamOrderId);
    if (!result.refunded) {
      // post() throws on success:0, so this is a defensive branch — do not
      // credit locally without confirmation.
      await markRentalNeedsReconcile(rental.id);
      return NextResponse.json(
        { error: "Refund could not be confirmed", pendingReconcile: true },
        { status: 502 },
      );
    }
  } catch (e) {
    if (
      e instanceof ProviderError &&
      e.httpStatus !== undefined &&
      e.httpStatus >= 400 &&
      e.httpStatus < 500 &&
      e.type !== "timeout"
    ) {
      // Definite rejection (e.g. SMS arrived between the eligibility check
      // and the call, or already refunded upstream) — nothing moves locally.
      const [current] = await db
        .select()
        .from(schema.rentals)
        .where(eq(schema.rentals.id, rental.id));
      if (current.status === "refunded" || current.status === "cancelled") {
        // A concurrent cancel already completed the refund — serve it.
        return NextResponse.json({ rental: serializeRental(current) });
      }
      return NextResponse.json(
        { error: "Refund rejected — the rental is no longer eligible" },
        { status: 409 },
      );
    }

    // Timeout / network / 5xx / unknown — NO local credit until confirmed.
    await db
      .update(schema.rentals)
      .set({ needsReconcile: true, reasonCode: "cancel_timeout", updatedAt: new Date() })
      .where(eq(schema.rentals.id, rental.id));
    return NextResponse.json(
      {
        error: "Refund pending confirmation — you will not be double-charged",
        rentalId: rental.id,
        status: "active",
        pendingReconcile: true,
      },
      { status: 202 },
    );
  }

  // --- Upstream confirmed: atomic active→refunded + wallet refund ---
  const credited = await refundActiveRental({
    rentalId: rental.id,
    amountKobo: refundAmountKobo,
    reasonCode: "user_canceled",
  });

  const [row] = await db
    .select()
    .from(schema.rentals)
    .where(eq(schema.rentals.id, rental.id));

  if (!credited && row.status !== "refunded") {
    // Race blocked the credit AND the row isn't refunded — flag it.
    await markRentalNeedsReconcile(rental.id);
  }

  return NextResponse.json({
    rental: serializeRental(row),
    refundedKobo:
      row.status === "refunded" && row.refundedKobo != null
        ? (row.refundedKobo as bigint).toString()
        : null,
  });
}