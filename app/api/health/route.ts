import { NextResponse } from "next/server";
import { db } from "@allotp/db";
import { sql } from "drizzle-orm";

/**
 * GET /api/health — public liveness probe (no auth, no sensitive data).
 *
 * For EXTERNAL monitors: Uptime Kuma website checks, Dokploy healthchecks,
 * load-balancer probes. Verifies the app is up AND Postgres is reachable
 * (a 200 here means a deposit could realistically be processed).
 *
 * Deliberately minimal: no versions, no env, no DB details — just ok/not-ok.
 * Per-loop worker freshness lives at /api/overwatch/health (staff-gated).
 */
export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);
  } catch {
    return NextResponse.json(
      { status: "degraded", db: "unreachable" },
      { status: 503 },
    );
  }
  return NextResponse.json(
    { status: "ok", db: "ok" },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
