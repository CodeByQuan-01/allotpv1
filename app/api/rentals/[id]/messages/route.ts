import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db, schema } from "@allotp/db";
import { eq, and, asc, desc } from "drizzle-orm";

/**
 * GET /api/rentals/[id]/messages — the rental's SMS inbox (chronological).
 *
 * Served entirely from our DB (the poll-rentals worker + rental.sms webhook
 * fill it) — clients may poll this as often as they like; the 3s throttle
 * (RENTAL_MESSAGES_MIN_INTERVAL_MS) applies to OUR upstream calls only.
 *
 * ANONYMIZATION: raw SMS + locally-extracted otp_code are the customer's own
 * messages. No provider/sender internals beyond what the SMS body contains.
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

  // Ownership check (404 for other users' rentals — no id leakage).
  const [rental] = await db
    .select({ id: schema.rentals.id })
    .from(schema.rentals)
    .where(and(eq(schema.rentals.id, id), eq(schema.rentals.userId, session.user.id)))
    .limit(1);

  if (!rental) {
    return NextResponse.json({ error: "Rental not found" }, { status: 404 });
  }

  const rawLimit = Number(req.nextUrl.searchParams.get("limit") ?? 100);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 500)
      : 100;
  const order = req.nextUrl.searchParams.get("order") === "desc" ? "desc" : "asc";

  const messages = await db
    .select({
      id: schema.rentalMessages.id,
      rawSms: schema.rentalMessages.rawSms,
      otpCode: schema.rentalMessages.otpCode,
      receivedAt: schema.rentalMessages.receivedAt,
      createdAt: schema.rentalMessages.createdAt,
    })
    .from(schema.rentalMessages)
    .where(eq(schema.rentalMessages.rentalId, rental.id))
    .orderBy(order === "desc" ? desc(schema.rentalMessages.receivedAt) : asc(schema.rentalMessages.receivedAt))
    .limit(limit);

  return NextResponse.json(
    {
      messages: messages.map((m) => ({
        id: m.id,
        rawSms: m.rawSms,
        otpCode: m.otpCode,
        receivedAt: m.receivedAt.toISOString(),
      })),
      count: messages.length,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}