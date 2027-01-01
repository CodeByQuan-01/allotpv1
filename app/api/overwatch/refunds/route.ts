import { NextRequest, NextResponse } from "next/server";
import { db, schema } from "@allotp/db";
import { sql, and, gte, lte, inArray, eq } from "drizzle-orm";
import { requireOverwatch } from "@/lib/overwatch";

/**
 * GET /api/overwatch/refunds — Refunds & Failed Orders table (Phase 6).
 *
 * Filterable, CSV-exportable view of every order that was refunded, released,
 * expired, cancelled, partially refunded, or needs reconciliation.
 *
 * Query params:
 *   ?type=otp|smm        (default: both)
 *   ?status=a,b,c        (comma-separated statuses)
 *   ?from=ISO&to=ISO     (date range on created_at)
 *   ?limit=N             (default 200, max 1000)
 *   ?format=csv          (download as CSV)
 */

interface RefundRow {
  orderId: string;
  type: "otp" | "smm";
  userId: string;
  status: string;
  provider: string | null;
  reasonCode: string | null;
  chargedKobo: string;
  refundedKobo: string;
  landedCostKobo: string;
  createdAt: string;
}

// Statuses that count as "refunded / failed" per order type
const OTP_REFUND_STATUSES = ["refunded", "released", "expired", "cancelled", "failed"];
const SMM_REFUND_STATUSES = ["partial", "canceled", "refunded", "released", "failed"];

export async function GET(req: NextRequest) {
  const guard = await requireOverwatch(req);
  if (!guard.ok) return guard.response;

  const params = req.nextUrl.searchParams;
  const typeFilter = params.get("type"); // otp | smm | null
  const statusFilter = params.get("status")?.split(",").filter(Boolean) ?? null;
  const from = params.get("from");
  const to = params.get("to");
  // P2-4: invalid date strings → Invalid Date → PG error → 500.
  if (
    (from && Number.isNaN(new Date(from).getTime())) ||
    (to && Number.isNaN(new Date(to).getTime()))
  ) {
    return NextResponse.json(
      { error: "Invalid 'from'/'to' date" },
      { status: 400 },
    );
  }
  // P2-4: NaN/negative limit reached the query → PG error → 500.
  const rawLimit = Number(params.get("limit") ?? 200);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 1000)
      : 200;
  const asCsv = params.get("format") === "csv";

  const wantOtp = !typeFilter || typeFilter === "otp";
  const wantSmm = !typeFilter || typeFilter === "smm";

  const rows: RefundRow[] = [];

  // --- OTP orders ---
  if (wantOtp) {
    const otpStatuses = statusFilter
      ? statusFilter.filter((s) => OTP_REFUND_STATUSES.includes(s))
      : OTP_REFUND_STATUSES;

    if (otpStatuses.length > 0) {
      const conditions = [inArray(schema.orders.status, otpStatuses)];
      if (from) conditions.push(gte(schema.orders.createdAt, new Date(from)));
      if (to) conditions.push(lte(schema.orders.createdAt, new Date(to)));

      const otpOrders = await db
        .select()
        .from(schema.orders)
        .where(and(...conditions))
        .orderBy(sql`${schema.orders.createdAt} DESC`)
        .limit(limit);

      for (const o of otpOrders) {
        rows.push({
          orderId: o.id,
          type: "otp",
          userId: o.userId,
          status: o.status,
          provider: o.upstreamProvider,
          reasonCode: o.reasonCode,
          chargedKobo: (o.chargedKobo as bigint).toString(),
          // OTP refunds return the full charged amount
          refundedKobo: ["refunded", "released"].includes(o.status)
            ? (o.chargedKobo as bigint).toString()
            : "0",
          landedCostKobo: (o.landedCostKobo as bigint).toString(),
          createdAt: o.createdAt.toISOString(),
        });
      }
    }
  }

  // --- SMM orders ---
  if (wantSmm) {
    const smmStatuses = statusFilter
      ? statusFilter.filter((s) => SMM_REFUND_STATUSES.includes(s))
      : SMM_REFUND_STATUSES;

    if (smmStatuses.length > 0) {
      const conditions = [inArray(schema.smmOrders.status, smmStatuses)];
      if (from) conditions.push(gte(schema.smmOrders.createdAt, new Date(from)));
      if (to) conditions.push(lte(schema.smmOrders.createdAt, new Date(to)));

      const smmOrders = await db
        .select()
        .from(schema.smmOrders)
        .where(and(...conditions))
        .orderBy(sql`${schema.smmOrders.createdAt} DESC`)
        .limit(limit);

      for (const o of smmOrders) {
        rows.push({
          orderId: o.id,
          type: "smm",
          userId: o.userId,
          status: o.status,
          provider: o.provider,
          reasonCode: o.reasonCode,
          chargedKobo: (o.chargedKobo as bigint).toString(),
          refundedKobo: (o.refundedKobo as bigint | null)?.toString() ?? "0",
          landedCostKobo: (o.landedCostKobo as bigint).toString(),
          createdAt: o.createdAt.toISOString(),
        });
      }
    }
  }

  // Sort merged results by date descending
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  if (asCsv) {
    const header = "order_id,type,user_id,status,provider,reason_code,charged_kobo,refunded_kobo,landed_cost_kobo,created_at";
    const lines = rows.map((r) =>
      [
        r.orderId,
        r.type,
        r.userId,
        r.status,
        r.provider ?? "",
        r.reasonCode ?? "",
        r.chargedKobo,
        r.refundedKobo,
        r.landedCostKobo,
        r.createdAt,
      ].join(","),
    );
    return new NextResponse([header, ...lines].join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv",
        "Content-Disposition": `attachment; filename="refunds-failed-orders-${Date.now()}.csv"`,
      },
    });
  }

  return NextResponse.json({ count: rows.length, rows });
}
