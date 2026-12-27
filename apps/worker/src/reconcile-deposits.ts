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

  // Find deposits that are pending but past their expiry time
  const expiredDeposits = await db
    .select()
    .from(schema.deposits)
    .where(
      and(
        eq(schema.deposits.status, "pending"),
        lt(schema.deposits.expiresAt, now),
      ),
    );

  if (expiredDeposits.length === 0) {
    console.log("[Reconcile Deposits] No expired deposits found");
    return;
  }

  console.log(`[Reconcile Deposits] Found ${expiredDeposits.length} expired deposits`);

  for (const deposit of expiredDeposits) {
    try {
      // TODO: Optionally query Bachs API for final status
      // For now, just mark as expired
      await db
        .update(schema.deposits)
        .set({
          status: "expired",
          updatedAt: new Date(),
        })
        .where(eq(schema.deposits.id, deposit.id));

      console.log(`[Reconcile Deposits] Marked deposit ${deposit.id} as expired`);
    } catch (error) {
      console.error(`[Reconcile Deposits] Error processing deposit ${deposit.id}:`, error);
    }
  }
}

/**
 * Start the reconcile-deposits worker with a cron schedule.
 * Runs every 5 minutes.
 */
export function startReconcileDepositsWorker(): void {
  console.log("[Reconcile Deposits] Worker started (every 5 minutes)");

  // Run immediately on start
  reconcileDeposits().catch((error) => {
    console.error("[Reconcile Deposits] Initial run error:", error);
  });

  // Schedule to run every 5 minutes
  setInterval(() => {
    reconcileDeposits().catch((error) => {
      console.error("[Reconcile Deposits] Scheduled run error:", error);
    });
  }, 5 * 60 * 1000);
}
