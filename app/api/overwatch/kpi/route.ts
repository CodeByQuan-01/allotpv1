import { NextRequest, NextResponse } from "next/server";
import { db, schema } from "@allotp/db";
import { sql } from "drizzle-orm";
import { requireOverwatch } from "@/lib/overwatch";

/**
 * GET /api/overwatch/kpi — pinned KPI live strip (Phase 6).
 *
 * Headline metrics for the Overwatch dashboard, polled from our DB (never
 * upstream providers).
 */
export async function GET(req: NextRequest) {
  const guard = await requireOverwatch(req);
  if (!guard.ok) return guard.response;

  const [users] = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(schema.user);

  const [otpOrders] = await db
    .select({
      total: sql<number>`COUNT(*)::int`,
      pending: sql<number>`COUNT(*) FILTER (WHERE status = 'pending')::int`,
      received: sql<number>`COUNT(*) FILTER (WHERE status = 'received')::int`,
      needsReconcile: sql<number>`COUNT(*) FILTER (WHERE needs_reconcile = TRUE)::int`,
    })
    .from(schema.orders);

  const [smmOrders] = await db
    .select({
      total: sql<number>`COUNT(*)::int`,
      active: sql<number>`COUNT(*) FILTER (WHERE status IN ('pending', 'in_progress', 'processing'))::int`,
      needsReconcile: sql<number>`COUNT(*) FILTER (WHERE needs_reconcile = TRUE)::int`,
    })
    .from(schema.smmOrders);

  const [deposits] = await db
    .select({
      total: sql<number>`COUNT(*)::int`,
      succeeded: sql<number>`COUNT(*) FILTER (WHERE status = 'succeeded')::int`,
      volumeKobo: sql<bigint>`COALESCE(SUM(amount_kobo) FILTER (WHERE status = 'succeeded'), 0)`,
    })
    .from(schema.deposits);

  const [failovers] = await db
    .select({
      count: sql<number>`COUNT(*)::int`,
    })
    .from(schema.failoverAuditEvents);

  return NextResponse.json({
    users: { total: users.count },
    otpOrders: {
      total: otpOrders.total,
      pending: otpOrders.pending,
      received: otpOrders.received,
      needsReconcile: otpOrders.needsReconcile,
    },
    smmOrders: {
      total: smmOrders.total,
      active: smmOrders.active,
      needsReconcile: smmOrders.needsReconcile,
    },
    deposits: {
      total: deposits.total,
      succeeded: deposits.succeeded,
      volumeKobo: (deposits.volumeKobo as bigint).toString(),
    },
    failoverEvents: { count: failovers.count },
  });
}
