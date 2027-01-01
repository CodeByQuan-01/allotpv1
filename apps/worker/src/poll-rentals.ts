import { db, schema } from "@allotp/db";
import { eq, and, lt, gt, sql } from "drizzle-orm";
import {
  ProviderError,
  rentalReminderDue,
} from "@allotp/providers";
import * as Sentry from "@sentry/node";
import { recordHeartbeat, pingHeartbeatUrls } from "./heartbeat";
import {
  rentalProvider,
  finalizeRentalPurchase,
  releaseRentalPurchase,
  markRentalNeedsReconcile,
  captureExtension,
  releaseExtensionHold,
  insertRentalMessage,
  sendRentalExpiryReminder,
  isPreActivationFailure,
  isUncertainFailure,
} from "../../../app/api/rentals/_shared";

/**
 * poll-rentals worker (Phase 4b).
 *
 * Responsibilities (tick every 10s):
 * 1. RETRY stuck purchases — pending rentals are re-dispatched with the SAME
 *    idempotency key (the rental row UUID = SMSPool Idempotency-Key), so a
 *    replayed response finalizes without double-buying. Retries stop at the
 *    24h upstream replay window (beyond that a retry could buy a SECOND
 *    rental) → needs_reconcile + Sentry, manual resolution only.
 * 2. RECONCILE timed-out extensions — pending_extension_* intent + upstream
 *    /rental/info decides capture vs release; a stranded extension hold can
 *    never leak.
 * 3. POLL MESSAGES for active rentals — the adapter enforces the provider's
 *    3s-per-rental cache client-side (RENTAL_MESSAGES_MIN_INTERVAL_MS); the
 *    10s tick + sequential loop never violates it. Insert only unseen rows
 *    (unique upstream_message_id + content dedupe).
 * 4. MARK expired actives — status-only transition, NO wallet movement
 *    (expiry never refunds — docs/05).
 * 5. FIRE missed 48h/24h reminders once — same rentalReminderDue() skip rule
 *    as upstream (duration < 2× lead time → never remind); atomic flag
 *    transition gates the email (webhook may have fired it first).
 */

/** Don't retry a purchase immediately — the route may still be in flight. */
const PURCHASE_RETRY_GRACE_MS = 30_000;
/** SMSPool replays Idempotency-Keys for 24h — beyond that, retry is unsafe. */
const PURCHASE_IDEMPOTENCY_WINDOW_MS = 24 * 3_600_000;

/** Rentals already alerted as stuck (in-memory; avoids Sentry spam per tick). */
const alertedStuckPurchases = new Set<string>();

export async function pollRentals(): Promise<void> {
  await retryPendingPurchases();
  await reconcileUncertainExtensions();
  await markExpiredRentals();
  await fireMissedReminders();
  await pollActiveRentalMessages();
}

// ---------------------------------------------------------------------------
// 1. Stuck purchase retries (same idempotency key — exact-once)
// ---------------------------------------------------------------------------

async function retryPendingPurchases(): Promise<void> {
  const cutoff = new Date(Date.now() - PURCHASE_RETRY_GRACE_MS);
  const pending = await db
    .select()
    .from(schema.rentals)
    .where(
      and(
        eq(schema.rentals.status, "pending"),
        lt(schema.rentals.createdAt, cutoff),
      ),
    )
    .limit(50);

  for (const rental of pending) {
    const chargedKobo = rental.chargedKobo as bigint;
    const ageMs = Date.now() - rental.createdAt.getTime();

    if (ageMs > PURCHASE_IDEMPOTENCY_WINDOW_MS) {
      // Upstream idempotency window expired — a retry could buy a SECOND
      // rental. Freeze: flag + alert, manual reconciliation only.
      if (!alertedStuckPurchases.has(rental.id)) {
        alertedStuckPurchases.add(rental.id);
        await markRentalNeedsReconcile(rental.id);
        Sentry.captureMessage(
          `rental purchase stuck pending >24h (${rental.id}) — idempotency window expired, needs manual reconciliation`,
          "error",
        );
        console.error(`[poll-rentals] rental ${rental.id} stuck pending >24h — needs_reconcile`);
      }
      continue;
    }

    try {
      const purchase = await rentalProvider.purchaseRental({
        id: rental.productId,
        days: rental.days,
        ...(rental.serviceId ? { serviceId: rental.serviceId } : {}),
        // SAME key as the original attempt — SMSPool replays within 24h.
        idempotencyKey: rental.id,
      });

      const finalized = await finalizeRentalPurchase({
        rentalId: rental.id,
        rentalCode: purchase.rentalCode,
        phoneNumber: purchase.phoneNumber,
        expiresAt: purchase.expiresAt,
        chargedKobo,
      });

      alertedStuckPurchases.delete(rental.id);
      if (finalized === "captured") {
        console.log(`[poll-rentals] rental ${rental.id} purchase finalized (idempotent replay)`);
      }
    } catch (e) {
      if (isPreActivationFailure(e)) {
        const reasonCode =
          e instanceof ProviderError && e.type === "OUT_OF_STOCK"
            ? "out_of_stock"
            : "provider_error";
        await releaseRentalPurchase({ rentalId: rental.id, chargedKobo, reasonCode });
        alertedStuckPurchases.delete(rental.id);
        console.log(`[poll-rentals] rental ${rental.id} purchase failed definitively (${reasonCode}) — hold released`);
      } else if (isUncertainFailure(e)) {
        // Stays pending — retried next tick inside the 24h window.
      } else {
        console.error(`[poll-rentals] unexpected purchase retry error for ${rental.id}:`, e);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Timed-out extension reconciliation (stranded-hold leak guard)
// ---------------------------------------------------------------------------

async function reconcileUncertainExtensions(): Promise<void> {
  const rows = await db
    .select()
    .from(schema.rentals)
    .where(
      and(
        eq(schema.rentals.status, "active"),
        eq(schema.rentals.needsReconcile, true),
        eq(schema.rentals.reasonCode, "extend_timeout"),
        gt(schema.rentals.pendingExtensionDays, 0),
      ),
    )
    .limit(50);

  for (const rental of rows) {
    if (!rental.upstreamOrderId) continue;
    const pendingDays = rental.pendingExtensionDays;
    const pendingKobo = rental.pendingExtensionKobo as bigint;

    try {
      const info = await rentalProvider.getRentalInfo(rental.upstreamOrderId);
      const localExpiryMs = rental.expiresAt?.getTime() ?? 0;

      if (info.expiresAt.getTime() > localExpiryMs) {
        // Upstream DID extend — apply the extension + capture the hold.
        // captureExtension clears pending_* + reconcile flags itself.
        const captured = await captureExtension({
          rentalId: rental.id,
          days: pendingDays,
          newExpiresAt: info.expiresAt,
          amountKobo: pendingKobo,
        });
        console.log(
          `[poll-rentals] rental ${rental.id} extension reconciled: upstream extended → ${captured}`,
        );
      } else {
        // Upstream did NOT extend — release the hold (releaseExtensionHold
        // clears pending_* + reconcile flags itself).
        await releaseExtensionHold({
          userId: rental.userId,
          rentalId: rental.id,
          amountKobo: pendingKobo,
        });
        console.log(
          `[poll-rentals] rental ${rental.id} extension reconciled: upstream unchanged → hold released`,
        );
      }
    } catch (e) {
      // Provider unreachable — leave flagged; retried next tick.
      console.error(`[poll-rentals] extension reconcile failed for ${rental.id}:`, e);
    }
  }
}

// ---------------------------------------------------------------------------
// 3. Expiry sweep (status-only — NEVER moves wallet money)
// ---------------------------------------------------------------------------

async function markExpiredRentals(): Promise<void> {
  const expired = await db
    .update(schema.rentals)
    .set({ status: "expired", updatedAt: new Date() })
    .where(
      and(
        eq(schema.rentals.status, "active"),
        lt(schema.rentals.expiresAt, new Date()),
      ),
    )
    .returning({ id: schema.rentals.id });

  if (expired.length > 0) {
    console.log(`[poll-rentals] marked ${expired.length} rental(s) expired (no wallet movement)`);
  }
}

// ---------------------------------------------------------------------------
// 4. Missed 48h/24h reminders (fire once; skip short rentals)
// ---------------------------------------------------------------------------

async function fireMissedReminders(): Promise<void> {
  const actives = await db
    .select()
    .from(schema.rentals)
    .where(
      and(
        eq(schema.rentals.status, "active"),
        gt(schema.rentals.expiresAt, new Date()),
        sql`(${schema.rentals.reminderSent48h} = FALSE OR ${schema.rentals.reminderSent24h} = FALSE)`,
      ),
    )
    .limit(100);

  const now = Date.now();

  for (const rental of actives) {
    if (!rental.expiresAt) continue;
    const totalDays = rental.days + rental.extendedDays;
    const hoursUntilExpiry = Math.floor(
      (rental.expiresAt.getTime() - now) / 3_600_000,
    );

    for (const leadHours of [48, 24] as const) {
      const alreadySent =
        leadHours === 48 ? rental.reminderSent48h : rental.reminderSent24h;
      if (alreadySent) continue;

      // Pure skip rule (docs/06): duration < 2× lead time → never remind.
      if (!rentalReminderDue({ totalDays, hoursUntilExpiry, leadHours })) {
        continue;
      }

      // Atomic flag transition — at most one email per flag even if the
      // webhook fires concurrently.
      const updated = await db
        .update(schema.rentals)
        .set(
          leadHours === 48
            ? { reminderSent48h: true, updatedAt: new Date() }
            : { reminderSent24h: true, updatedAt: new Date() },
        )
        .where(
          and(
            eq(schema.rentals.id, rental.id),
            eq(
              leadHours === 48 ? schema.rentals.reminderSent48h : schema.rentals.reminderSent24h,
              false,
            ),
          ),
        )
        .returning({ id: schema.rentals.id });

      if (updated.length === 0) continue; // webhook won the race

      const sent = await sendRentalExpiryReminder(rental.userId, leadHours);
      console.log(
        `[poll-rentals] rental ${rental.id}: missed ${leadHours}h reminder ${sent ? "emailed" : "not emailed"}`,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// 5. Message polling (3s-per-rental throttle is adapter-enforced)
// ---------------------------------------------------------------------------

async function pollActiveRentalMessages(): Promise<void> {
  const actives = await db
    .select()
    .from(schema.rentals)
    .where(
      and(
        eq(schema.rentals.status, "active"),
        gt(schema.rentals.expiresAt, new Date()),
        sql`${schema.rentals.upstreamOrderId} IS NOT NULL`,
      ),
    )
    .limit(100);

  for (const rental of actives) {
    if (!rental.upstreamOrderId) continue;
    try {
      // SMSPool caches /rental/retrieve_messages 3s per rental; the adapter
      // guarantees >= RENTAL_MESSAGES_MIN_INTERVAL_MS between upstream calls
      // per code (client-side cache). Sequential loop + 10s tick respects it.
      const result = await rentalProvider.getRentalMessages(rental.upstreamOrderId);
      for (const m of result.messages) {
        await insertRentalMessage({
          rentalId: rental.id,
          upstreamMessageId: `msg:${m.id}`,
          rawSms: m.message,
          receivedAt: m.receivedAt,
        });
      }
    } catch (e) {
      console.error(`[poll-rentals] message poll failed for ${rental.id}:`, e);
    }
  }
}

// ---------------------------------------------------------------------------

/**
 * Start the rentals worker. Returns a stop handle (clears the interval) for
 * graceful shutdown. The heartbeat is recorded after every run settles —
 * 10s ticks are throttled to ~1 DB write / 30s by recordHeartbeat (status
 * flips write immediately).
 */
export function startPollRentalsWorker(): () => void {
  console.log("[poll-rentals] Worker started");
  // Run every 10 seconds (> RENTAL_MESSAGES_MIN_INTERVAL_MS = 3s, so the
  // adapter's per-rental cache never serves stale-by-design data).
  const run = async () => {
    let ok = true;
    let error: unknown;
    try {
      await pollRentals();
    } catch (err) {
      ok = false;
      error = err;
      console.error("[poll-rentals] Run error:", err);
    }
    await recordHeartbeat("poll-rentals", { ok, error });
    pingHeartbeatUrls("poll-rentals", ok);
  };
  void run();
  const timer = setInterval(() => void run(), 10 * 1000);
  return () => clearInterval(timer);
}