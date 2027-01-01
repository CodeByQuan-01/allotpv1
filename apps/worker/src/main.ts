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
  startRetentionWorker,
} from "./index";

/**
 * Worker entrypoint (M-6, DAST 2026-12-29): `apps/worker`'s start script
 * pointed here but the file never existed — workers could not start anywhere.
 *
 * Starts all six background loops in ONE process:
 *   - poll-orders        (5s tick)  delivery polling + timeout auto-refunds
 *   - poll-balances      (10m tick) provider balance refresh (waterfall fuel)
 *   - reconcile-deposits         stuck/expired deposit reconciliation
 *   - poll-smorders             SMM delivery polling + partial/full refunds
 *                               + stuck-no-provider sweeper (P1-8 case b)
 *   - poll-rentals      (10s tick) rental purchase retries, message polling,
 *                                 expiry sweep, 48h/24h reminders, extension
 *                                 reconcile
 *   - retention-purge   (daily)  30-day PII retention (orders phone/otp,
 *                                 rental_messages, rentals phone_number)
 *
 * Each loop UPSERTs a `worker_heartbeats` row (throttled ~30s/loop, status
 * flips immediate) and can ping external dead-man switches via HEARTBEAT_PINGS
 * (docs/12 §6 "Monitoring"). GET /api/overwatch/health is the internal view.
 *
 * Run it under Doppler so secrets never touch disk (docs/12 §4.2):
 *   doppler run -- pnpm --filter @allotp/worker start
 *
 * Host requirement: any persistent process host (Azure VM / this Mac).
 * Vercel serverless CANNOT run these (docs/11 §8) — webhooks carry the
 * happy path; this is the rescue path for everything else.
 */

/** Max time to wait for in-flight runs after stops are called (SIGTERM drain). */
const DRAIN_TIMEOUT_MS = 5_000;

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
  // Each start*Worker returns a stop handle that clears its intervals/timers.
  const stops: Array<() => void> = [
    startPollOrdersWorker(),
    startPollBalancesWorker(),
    startReconcileDepositsWorker(),
    startPollSmmOrdersWorker(),
    startPollRentalsWorker(),
    startRetentionWorker(),
  ];
  console.log("[worker] all 6 workers started.");

  // One bad tick must never kill the whole process.
  process.on("unhandledRejection", (reason) => {
    console.error("[worker] unhandled rejection (kept running):", reason);
  });
  process.on("uncaughtException", (err) => {
    console.error("[worker] uncaught exception (kept running):", err);
  });

  // Graceful shutdown for docker stop / systemd: stop scheduling new runs,
  // then wait up to 5s for in-flight work to settle before exiting. A second
  // signal force-exits immediately (stuck in-flight run shouldn't pin the
  // container past the orchestrator's kill deadline).
  let draining = false;
  const shutdown = (signal: string) => {
    if (draining) {
      console.log(`[worker] second ${signal} — force exiting.`);
      process.exit(0);
    }
    draining = true;
    console.log(
      `[worker] ${signal} received — draining (waiting up to ${DRAIN_TIMEOUT_MS / 1000}s for in-flight work)…`,
    );
    for (const stop of stops) {
      try {
        stop();
      } catch (error) {
        console.error("[worker] stop handle failed:", error);
      }
    }
    // In-flight runs finish on their own (each loop's promise settles and its
    // interval is already cleared). Wait the drain window, then exit. The
    // timer is deliberately NOT unref'd so the drain is deterministic even if
    // no other handle is keeping the event loop alive.
    setTimeout(() => {
      console.log("[worker] drain window elapsed — exiting.");
      process.exit(0);
    }, DRAIN_TIMEOUT_MS);
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((error) => {
  console.error("[worker] fatal startup error:", error);
  process.exit(1);
});