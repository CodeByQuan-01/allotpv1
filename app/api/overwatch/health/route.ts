import { NextRequest, NextResponse } from "next/server";
import { db, schema } from "@allotp/db";
import { sql } from "drizzle-orm";
import { requireOverwatch } from "@/lib/overwatch";

/**
 * GET /api/overwatch/health — worker liveness + per-loop freshness
 * (internal view; the Overwatch console can poll this).
 *
 * Reads `worker_heartbeats` (each poller UPSERTs after its runs, throttled
 * to ~30s/loop by the worker) and flags loops whose last heartbeat is older
 * than their expected cadence, plus DB connectivity. Loops that have NEVER
 * reported are flagged too (missing row = not running).
 *
 * EXTERNAL dead-man alerting (worker stopped entirely) is a separate
 * mechanism: the worker pings HEARTBEAT_PINGS URLs (Uptime Kuma push
 * monitors / healthchecks.io) directly — this route requires an Overwatch
 * session, so monitors can't use it.
 *
 * Always 200 with an `ok` flag (the UI renders per-loop state; a 503 here
 * would hide the details behind a fetch-error path).
 */

/** Max acceptable heartbeat age per loop (seconds). */
const STALE_AFTER_SEC: Record<string, number> = {
  "poll-orders": 120, // 5s tick, heartbeat throttled ~30s
  "poll-smorders": 180, // 30s tick
  "poll-rentals": 120, // 10s tick
  "poll-balances": 1800, // 10min tick
  "reconcile-deposits": 900, // 5min tick
  "retention-purge": 172800, // daily
};

type HealthCheck = {
  loop: string;
  lastRunAt: string | null;
  ageSeconds: number | null;
  lastStatus: string;
  lastError: string | null;
  runCount: string;
  staleAfterSeconds: number;
  stale: boolean;
  note?: string;
};

export async function GET(req: NextRequest) {
  const guard = await requireOverwatch(req);
  if (!guard.ok) return guard.response;

  // DB connectivity — everything else depends on it.
  let dbOk = true;
  try {
    await db.execute(sql`SELECT 1`);
  } catch {
    dbOk = false;
  }

  const checks: HealthCheck[] = [];
  const now = Date.now();

  if (dbOk) {
    try {
      const rows = await db.select().from(schema.workerHeartbeats);
      const byLoop = new Map(rows.map((r) => [r.loop, r]));

      for (const [loop, threshold] of Object.entries(STALE_AFTER_SEC)) {
        const row = byLoop.get(loop);
        byLoop.delete(loop);
        if (!row) {
          checks.push({
            loop,
            lastRunAt: null,
            ageSeconds: null,
            lastStatus: "missing",
            lastError: null,
            runCount: "0",
            staleAfterSeconds: threshold,
            stale: true,
            note: "never reported — loop not running?",
          });
          continue;
        }
        const ageSec = Math.round((now - row.lastRunAt.getTime()) / 1000);
        checks.push({
          loop,
          lastRunAt: row.lastRunAt.toISOString(),
          ageSeconds: ageSec,
          lastStatus: row.lastStatus,
          lastError: row.lastError,
          runCount: (row.runCount as bigint).toString(),
          staleAfterSeconds: threshold,
          stale: row.lastStatus !== "ok" || ageSec > threshold,
        });
      }

      // Unknown loops (e.g. a new worker loop not in the table above) —
      // surface them rather than hide them.
      for (const [loop, row] of byLoop) {
        const ageSec = Math.round((now - row.lastRunAt.getTime()) / 1000);
        checks.push({
          loop,
          lastRunAt: row.lastRunAt.toISOString(),
          ageSeconds: ageSec,
          lastStatus: row.lastStatus,
          lastError: row.lastError,
          runCount: (row.runCount as bigint).toString(),
          staleAfterSeconds: 600,
          stale: row.lastStatus !== "ok" || ageSec > 600,
          note: "not in the expected-loop list",
        });
      }
    } catch (error) {
      console.error("[overwatch/health] heartbeat read failed:", error);
    }
  }

  checks.sort(
    (a, b) => Number(b.stale) - Number(a.stale) || a.loop.localeCompare(b.loop),
  );

  const allOk = dbOk && checks.length > 0 && checks.every((c) => !c.stale);
  return NextResponse.json({
    ok: allOk,
    db: dbOk ? "ok" : "unreachable",
    checks,
  });
}
