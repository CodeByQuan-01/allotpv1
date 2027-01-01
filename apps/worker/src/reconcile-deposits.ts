import { db, schema } from "@allotp/db";
import { eq, and, lt } from "drizzle-orm";
import { recordHeartbeat, pingHeartbeatUrls } from "./heartbeat";

/**
 * Reconcile deposits worker.
 *
 * Responsibilities:
 * 1. Check for deposits that have expired (past expiresAt) but are still pending
 * 2. Mark them as expired
 * 3. Optionally query Bachs API for final status (if webhook was missed)
 *
 * Schedule: Run every 5 minutes via cron or similar scheduler
 */
export async function reconcileDeposits(): Promise<void> {
  const now = new Date();

  // P1-6 (audit): ONE batched, guarded UPDATE — no SELECT-then-write race.
  // The `status = 'pending'` predicate IS the race lock: a deposit that left
  // pending between scheduling and this write (e.g. a late
  // `collection.succeeded` webhook that credited the wallet) is never stomped
  // to 'expired'. RETURNING tells us exactly what we expired.
  const expired = await db
    .update(schema.deposits)
    .set({ status: "expired", updatedAt: now })
    .where(
      and(
        eq(schema.deposits.status, "pending"),
        lt(schema.deposits.expiresAt, now),
      ),
    )
    .returning({ id: schema.deposits.id });

  if (expired.length === 0) {
    console.log("[Reconcile Deposits] No expired deposits found");
    return;
  }

  console.log(
    `[Reconcile Deposits] Marked ${expired.length} deposit(s) expired: ${expired
      .map((d) => d.id)
      .join(", ")}`,
  );
  // TODO (Phase 7): query Bachs API for final status of expired deposits
  // (missed-webhook recovery).
}

/**
 * Start the reconcile-deposits worker. Runs every 5 minutes.
 *
 * Returns a stop handle (clears the interval) for graceful shutdown. The
 * heartbeat is recorded after every run settles — 5-minute ticks write ~1 DB
 * write each (well under the throttle floor).
 */
export function startReconcileDepositsWorker(): () => void {
  console.log("[Reconcile Deposits] Worker started (every 5 minutes)");

  // P1-4 pattern: in-flight guard — a slow run (e.g. DB contention) skips the
  // next tick instead of stacking overlapping reconciliations.
  let inFlight = false;
  const run = async () => {
    if (inFlight) return;
    inFlight = true;
    let ok = true;
    let error: unknown;
    try {
      await reconcileDeposits();
    } catch (err) {
      ok = false;
      error = err;
      console.error("[Reconcile Deposits] Run error:", err);
    } finally {
      inFlight = false;
    }
    await recordHeartbeat("reconcile-deposits", { ok, error });
    pingHeartbeatUrls("reconcile-deposits", ok);
  };
  void run();
  const timer = setInterval(() => void run(), 5 * 60 * 1000);
  return () => clearInterval(timer);
}
