// Sentry MUST initialize before any other module (v8+ requirement).
// No-op without SENTRY_DSN — see sentry-init.ts.
import "./sentry-init";
import { restoreCircuits } from "@allotp/providers";
import {
  startPollOrdersWorker,
  startPollBalancesWorker,
  startReconcileDepositsWorker,
  startPollSmmOrdersWorker,
  startPollRentalsWorker,
} from "./index";

/**
 * Worker entrypoint (M-6, DAST 2026-12-29): `apps/worker`'s start script
 * pointed here but the file never existed — workers could not start anywhere.
 *
 * Starts all five background loops in ONE process:
 *   - poll-orders        (5s tick)  delivery polling + timeout auto-refunds
 *   - poll-balances      (10m tick) provider balance refresh (waterfall fuel)
 *   - reconcile-deposits         stuck/expired deposit reconciliation
 *   - poll-smorders             SMM delivery polling + partial/full refunds
 *   - poll-rentals      (10s tick) rental purchase retries, message polling,
 *                           expiry sweep, 48h/24h reminders, extension reconcile
 *
 * Run it under Doppler so secrets never touch disk (docs/12 §4.2):
 *   doppler run -- pnpm --filter @allotp/worker start
 *
 * Host requirement: any persistent process host (Azure VM / this Mac).
 * Vercel serverless CANNOT run these (docs/11 §8) — webhooks carry the
 * happy path; this is the rescue path for everything else.
 */
async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    console.error("[worker] DATABASE_URL is not set — exiting.");
    process.exit(1);
  }

  // P2-10: restore circuit-breaker state from Postgres BEFORE the loops
  // start — otherwise every worker restart sends a cooling-down provider
  // three more failures before the in-memory breaker re-opens.
  try {
    await restoreCircuits();
  } catch (error) {
    console.error("[worker] restoreCircuits failed (continuing):", error);
  }

  console.log("[worker] starting AllOTP background workers…");
  startPollOrdersWorker();
  startPollBalancesWorker();
  startReconcileDepositsWorker();
  startPollSmmOrdersWorker();
  startPollRentalsWorker();
  console.log("[worker] all 5 workers started.");

  // One bad tick must never kill the whole process.
  process.on("unhandledRejection", (reason) => {
    console.error("[worker] unhandled rejection (kept running):", reason);
  });
  process.on("uncaughtException", (err) => {
    console.error("[worker] uncaught exception (kept running):", err);
  });

  // Clean shutdown for docker stop / systemd.
  const shutdown = (signal: string) => {
    console.log(`[worker] ${signal} received — exiting.`);
    process.exit(0);
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((error) => {
  console.error("[worker] fatal startup error:", error);
  process.exit(1);
});