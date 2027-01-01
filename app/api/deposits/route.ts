import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db, schema } from "@allotp/db";
import { eq, desc } from "drizzle-orm";

/**
 * GET /api/deposits — the authenticated user's deposit history.
 *
 * Amounts are integer kobo (strings). Status: pending | succeeded | failed |
 * expired | underpaid.
 */
export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // P2-4: Number("abc") → NaN flowed into .limit() → PG error → 500.
  const rawLimit = Number(req.nextUrl.searchParams.get("limit") ?? 50);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 200)
      : 50;

  const rows = await db
    .select({
      id: schema.deposits.id,
      amountKobo: schema.deposits.amountKobo,
      gatewayFeeKobo: schema.deposits.gatewayFeeKobo,
      status: schema.deposits.status,
      paymentMethodType: schema.deposits.paymentMethodType,
      createdAt: schema.deposits.createdAt,
    })
    .from(schema.deposits)
    .where(eq(schema.deposits.userId, session.user.id))
    .orderBy(desc(schema.deposits.createdAt))
    .limit(limit);

  return NextResponse.json({
    deposits: rows.map((d) => ({
      id: d.id,
      amountKobo: (d.amountKobo as bigint).toString(),
      gatewayFeeKobo:
        d.gatewayFeeKobo != null ? (d.gatewayFeeKobo as bigint).toString() : null,
      status: d.status,
      paymentMethodType: d.paymentMethodType,
      createdAt: d.createdAt.toISOString(),
    })),
  });
}
