import { db, schema } from "@allotp/db";
import { and, inArray, lt, sql } from "drizzle-orm";
import { recordHeartbeat, pingHeartbeatUrls } from "./heartbeat";

/**
 * Retention worker — the documented 30-day PII retention TTL.
 *
 * The schema promises this in three places:
 *   - orders.phone_number / orders.otp_code: "masked/purged after 30-day
 *     retention TTL" (packages/db/src/schema.ts)
 *   - rentals.phone_number: "PII — mask/purge after 30-day retention TTL
 *     (TODO: purge job)"
 *   - rental_messages: message CONTENT is PII (raw SMS + extracted OTP).
 *
 * Runs at startup, then every 24h, with an in-flight guard. Every statement
 * is idempotent (re-running a purge that already happened is a no-op) and is
 * wrapped in its own try/catch so one failing statement never crashes the
 * loop or blocks the others.
 *
 * Heartbeat loop name: `retention-purge` (matches the Overwatch health
 * route's expected-loop list; daily cadence, 172800s staleness threshold).
 */

/** Documented retention window (days) before PII is purged. */
const RETENTION_DAYS = 30;
const RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * Order statuses safe to purge. These are terminal/settled states where the
 * OTP is long spent. `pending`, `canceling` and `needs_reconcile` are NEVER
 * touched — an in-flight or disputed order may still need its phone/OTP for
 * support (same protection the stuck-pending sweeper relies on).
 */
const PURGEABLE_ORDER_STATUSES = [
  "received",
  "captured",
  "released",
  "refunded",
  "expired",
  "cancelled",
] as const;

export type RetentionResult = {
  ordersPurged: number;
  rentalMessagesDeleted: number;
  rentalsPurged: number;
  errors: string[];
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Run one retention pass. Never throws — per-statement failures are caught,
 * logged and collected into `errors` so the caller can still record a
 * (partial) heartbeat. Idempotent / re-runnable.
 */
export async function runRetentionPurge(): Promise<RetentionResult> {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const result: RetentionResult = {
    ordersPurged: 0,
    rentalMessagesDeleted: 0,
    rentalsPurged: 0,
    errors: [],
  };

  // 1. orders — NULL the phone/OTP PII on terminal orders past the TTL.
  //    Pricing/financial snapshot columns are untouched (immutable contract).
  try {
    const purged = await db
      .update(schema.orders)
      .set({ phoneNumber: null, otpCode: null })
      .where(
        and(
          lt(schema.orders.createdAt, cutoff),
          inArray(
            schema.orders.status,
            [...PURGEABLE_ORDER_STATUSES],
          ),
          // Only count rows that actually carried PII, so the logged count
          // reflects real purges and re-runs are cheap no-ops.
          sql`(${schema.orders.phoneNumber} IS NOT NULL OR ${schema.orders.otpCode} IS NOT NULL)`,
        ),
      )
      .returning({ id: schema.orders.id });
    result.ordersPurged = purged.length;
  } catch (error) {
    result.errors.push(`orders: ${messageOf(error)}`);
    console.error("[retention] orders purge failed:", error);
  }

  // 2. rental_messages — DELETE rows past the TTL.
  //
  //    NOTE: rental_messages is tagged "APPEND-ONLY (app convention)" in the
  //    schema. This DELETE intentionally overrides that convention: the
  //    documented 30-day PII retention applies to message CONTENT (raw_sms +
  //    otp_code are exactly the PII the orders table purges on the same TTL).
  //    The append-only convention protects ledger/audit integrity; message
  //    bodies are transient OTP carrier data with no audit value after the
  //    OTP is spent, and retaining them past the TTL would contradict the
  //    privacy promise made for orders.phone_number/otp_code.
  try {
    const deleted = await db
      .delete(schema.rentalMessages)
      .where(lt(schema.rentalMessages.createdAt, cutoff))
      .returning({ id: schema.rentalMessages.id });
    result.rentalMessagesDeleted = deleted.length;
  } catch (error) {
    result.errors.push(`rental_messages: ${messageOf(error)}`);
    console.error("[retention] rental_messages purge failed:", error);
  }

  // 3. rentals — NULL the phone_number PII past the TTL, keeping the
  //    financial/pricing snapshot columns (immutable contract). The schema
  //    documents this column as "PII — mask/purge after 30-day retention
  //    TTL (TODO: purge job)" — this IS that purge job, unconditional on
  //    status (a message's rental_code lives in upstream_order_id, which is
  //    kept, so in-flight message polling is unaffected). The
  //    `IS NOT NULL` guard makes re-runs true no-ops and keeps the logged
  //    count equal to rows actually purged.
  try {
    const purged = await db
      .update(schema.rentals)
      .set({ phoneNumber: null })
      .where(
        and(
          lt(schema.rentals.createdAt, cutoff),
          sql`${schema.rentals.phoneNumber} IS NOT NULL`,
        ),
      )
      .returning({ id: schema.rentals.id });
    result.rentalsPurged = purged.length;
  } catch (error) {
    result.errors.push(`rentals: ${messageOf(error)}`);
    console.error("[retention] rentals purge failed:", error);
  }

  console.log(
    `[retention] purge complete: orders=${result.ordersPurged} ` +
      `rental_messages=${result.rentalMessagesDeleted} ` +
      `rentals=${result.rentalsPurged} errors=${result.errors.length}`,
  );
  return result;
}

/**
 * Start the retention worker. Runs immediately at startup, then every 24h.
 * Returns a stop handle that clears the interval (graceful shutdown).
 */
export function startRetentionWorker(): () => void {
  console.log("[retention-purge] Worker started (daily)");

  // In-flight guard (P1-4 pattern) — a slow pass skips the next tick instead
  // of stacking overlapping purges.
  let inFlight = false;
  const run = async () => {
    if (inFlight) return;
    inFlight = true;
    let ok = true;
    let error: unknown;
    try {
      const result = await runRetentionPurge();
      if (result.errors.length > 0) {
        ok = false;
        error = new Error(result.errors.join("; "));
      }
    } catch (err) {
      // runRetentionPurge catches per-statement; this is a defensive net.
      ok = false;
      error = err;
      console.error("[retention-purge] Run error:", err);
    } finally {
      inFlight = false;
    }
    await recordHeartbeat("retention-purge", { ok, error });
    pingHeartbeatUrls("retention-purge", ok);
  };

  // Run at startup, then every 24h.
  void run();
  const timer = setInterval(() => void run(), RETENTION_INTERVAL_MS);
  return () => clearInterval(timer);
}