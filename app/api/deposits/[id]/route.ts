import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db, schema } from "@allotp/db";
import { and, eq, or } from "drizzle-orm";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/deposits/:id — single deposit status for the success-page poller.
 *
 * Auth + ownership required (404 for other users' rows to avoid leaking ids).
 * `:id` accepts either our deposit UUID or the Bachs checkout session id
 * (Bachs redirects may carry only `?checkout_id=`). Amounts are integer kobo
 * strings, same shape as the list endpoint.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const ref = (id ?? "").trim();
  if (!ref || ref.length > 255) {
    return NextResponse.json({ error: "Deposit not found" }, { status: 404 });
  }

  // Only compare against the uuid column when the ref is a valid UUID —
  // otherwise Postgres raises 22P02 invalid input syntax for type uuid.
  const match = UUID_RE.test(ref)
    ? or(
        eq(schema.deposits.id, ref),
        eq(schema.deposits.bachsCheckoutId, ref),
      )
    : eq(schema.deposits.bachsCheckoutId, ref);

  const [d] = await db
    .select({
      id: schema.deposits.id,
      amountKobo: schema.deposits.amountKobo,
      gatewayFeeKobo: schema.deposits.gatewayFeeKobo,
      status: schema.deposits.status,
      paymentMethodType: schema.deposits.paymentMethodType,
      createdAt: schema.deposits.createdAt,
      updatedAt: schema.deposits.updatedAt,
    })
    .from(schema.deposits)
    .where(and(eq(schema.deposits.userId, session.user.id), match))
    .limit(1);

  if (!d) {
    return NextResponse.json({ error: "Deposit not found" }, { status: 404 });
  }

  return NextResponse.json({
    id: d.id,
    amountKobo: (d.amountKobo as bigint).toString(),
    gatewayFeeKobo:
      d.gatewayFeeKobo != null ? (d.gatewayFeeKobo as bigint).toString() : null,
    status: d.status,
    paymentMethodType: d.paymentMethodType,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  });
}
