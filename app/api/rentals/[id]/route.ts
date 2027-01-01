import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db, schema } from "@allotp/db";
import { refundEligibility } from "@allotp/providers";
import { eq, and, count } from "drizzle-orm";
import { findRentalProduct, serializeRental } from "../_shared";

/**
 * GET /api/rentals/[id] — rental detail + ownership check + message summary.
 *
 * ANONYMIZATION (docs §1): no provider name, no rental_code (upstream id),
 * no landed/upstream costs. The phone number IS returned (the customer owns
 * it — same contract as /api/orders returning phoneNumber).
 *
 * `canCancel` is computed live with the pure refundEligibility() matrix
 * (refund metadata snapshot + SMS count + purchase window); `cancelReason`
 * explains an ineligible result.
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!UUID_RE.test(id ?? "")) {
    return NextResponse.json({ error: "Rental not found" }, { status: 404 });
  }

  const [rental] = await db
    .select()
    .from(schema.rentals)
    .where(and(eq(schema.rentals.id, id), eq(schema.rentals.userId, session.user.id)))
    .limit(1);

  if (!rental) {
    // 404 (not 403) for other users' rows — avoids leaking id existence.
    return NextResponse.json({ error: "Rental not found" }, { status: 404 });
  }

  const [msgCount] = await db
    .select({ value: count() })
    .from(schema.rentalMessages)
    .where(eq(schema.rentalMessages.rentalId, rental.id));
  const messageCount = msgCount?.value ?? 0;

  // canExtend: active + product type 1 (extendable). Catalog lookup is
  // 60s-cached; when unavailable we fail closed (no Extend button).
  let canExtend = false;
  try {
    const product = await findRentalProduct(rental.productId);
    canExtend =
      rental.status === "active" &&
      product !== null &&
      product.type === 1 &&
      rental.expiresAt !== null &&
      rental.expiresAt.getTime() > Date.now();
  } catch {
    canExtend = false;
  }

  // canCancel: live refund-eligibility matrix (docs/05 user_canceled path).
  const eligibility = refundEligibility({
    isRefundable: rental.isRefundable === 1 ? 1 : 0,
    refundWithinHours: rental.refundWithinHours,
    refundMinDays: rental.refundMinDays,
    // Total duration purchased (base + extensions) for the min-days check.
    days: rental.days + rental.extendedDays,
    purchasedAt: rental.createdAt,
    smsReceivedCount: messageCount,
    now: new Date(),
  });
  const canCancel = rental.status === "active" && eligibility.eligible;

  return NextResponse.json({
    rental: {
      ...serializeRental(rental),
      messageCount,
      canExtend,
      canCancel,
      ...(canCancel ? {} : { cancelReason: eligibility.reason }),
    },
  });
}