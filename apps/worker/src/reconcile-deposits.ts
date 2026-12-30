import { db, schema } from "@allotp/db";
import { eq, and, lt } from "drizzle-orm";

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
 * Start the reconcile-deposits worker.
 * Runs every 5 minutes.
 */
export function startReconcileDepositsWorker(): void {
  console.log("[Reconcile Deposits] Worker started (every 5 minutes)");

  // P1-4 pattern: in-flight guard — a slow run (e.g. DB contention) skips the
  // next tick instead of stacking overlapping reconciliations.
  let inFlight = false;
  const run = () => {
    if (inFlight) return;
    inFlight = true;
    reconcileDeposits()
      .catch((error) => {
        console.error("[Reconcile Deposits] Run error:", error);
      })
      .finally(() => {
        inFlight = false;
      });
  };
  run();
  setInterval(run, 5 * 60 * 1000);
}
