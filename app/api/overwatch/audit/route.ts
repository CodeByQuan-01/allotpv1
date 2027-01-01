import { NextRequest, NextResponse } from "next/server";
import { db, schema } from "@allotp/db";
import { sql, and, gte, lte, desc, eq } from "drizzle-orm";
import { requireOverwatch } from "@/lib/overwatch";

/**
 * GET /api/overwatch/audit — Audit Log (Phase 6).
 *
 * Failover audit events: every pre-dispatch waterfall hop (insufficient
 * balance, circuit breaker cooldown, stale balance, pre-order refusal), plus
 * other notable operational events.
 *
 * Query params:
 *   ?provider=herosms   (filter from_provider or to_provider)
 *   ?reason=insufficient_balance
 *   ?from=ISO&to=ISO
 *   ?limit=N            (default 100, max 500)
 *   ?offset=N           (pagination)
 */
export async function GET(req: NextRequest) {
  const guard = await requireOverwatch(req);
  if (!guard.ok) return guard.response;

  const params = req.nextUrl.searchParams;
  const provider = params.get("provider");
  const reason = params.get("reason");
  const from = params.get("from");
  const to = params.get("to");
  // P2-4: NaN/negative limit or offset reached the query → PG error → 500.
  const rawLimit = Number(params.get("limit") ?? 100);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 500)
      : 100;
  const rawOffset = Number(params.get("offset") ?? 0);
  const offset =
    Number.isFinite(rawOffset) && rawOffset > 0 ? Math.floor(rawOffset) : 0;

  const conditions = [];
  if (provider) {
    conditions.push(
      sql`(${schema.failoverAuditEvents.fromProvider} = ${provider} OR ${schema.failoverAuditEvents.toProvider} = ${provider})`,
    );
  }
  if (reason) conditions.push(eq(schema.failoverAuditEvents.reason, reason));
  // P2-4: invalid date strings → Invalid Date → PG error → 500.
  if (from) {
    const fromDate = new Date(from);
    if (Number.isNaN(fromDate.getTime())) {
      return NextResponse.json({ error: "Invalid 'from' date" }, { status: 400 });
    }
    conditions.push(gte(schema.failoverAuditEvents.createdAt, fromDate));
  }
  if (to) {
    const toDate = new Date(to);
    if (Number.isNaN(toDate.getTime())) {
      return NextResponse.json({ error: "Invalid 'to' date" }, { status: 400 });
    }
    conditions.push(lte(schema.failoverAuditEvents.createdAt, toDate));
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const events = await db
    .select()
    .from(schema.failoverAuditEvents)
    .where(where)
    .orderBy(desc(schema.failoverAuditEvents.createdAt))
    .limit(limit)
    .offset(offset);

  const [countRow] = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(schema.failoverAuditEvents)
    .where(where);

  return NextResponse.json({
    total: countRow.count,
    limit,
    offset,
    events: events.map((e) => ({
      id: e.id,
      orderId: e.orderId,
      fromProvider: e.fromProvider,
      toProvider: e.toProvider,
      reason: e.reason,
      detail: e.detail,
      createdAt: e.createdAt.toISOString(),
    })),
  });
}
