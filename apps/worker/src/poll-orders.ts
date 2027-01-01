import { db, schema, appendLedgerEntry, captureOrderHold } from "@allotp/db";
import { eq, and, inArray, sql, asc, lt } from "drizzle-orm";
import {
  SmsPoolProvider,
  HeroSmsProvider,
  TigerSmsProvider,
  type OrderStatus,
} from "@allotp/providers";
import { recordHeartbeat, pingHeartbeatUrls } from "./heartbeat";

/**
 * Poll-orders worker.
 *
 * Polling fallback strategy (from AGENTS.md §4.5):
 * - SMSPool: PREFER batch polling POST /request/active (returns all active
 *   orders at once) instead of hammering per-order POST /sms/check (which
 *   triggers rate limits at high volume).
 * - HeroSMS: getStatusV2 polling fallback (webhook is primary).
 * - Tiger SMS: getStatus polling every few seconds (webhook is primary).
 *
 * On terminal status without a code → guaranteed auto-refund with reason code.
 * OTP cancel-vs-SMS race lock: atomic transitions, never refund a 'received' order.
 */

const smspool = new SmsPoolProvider();
const herosms = new HeroSmsProvider();
const tigersms = new TigerSmsProvider();

/** Map provider order status to our auto-refund decision. */
function shouldAutoRefund(status: OrderStatus, code?: string): boolean {
  // Refund if terminal without a code
  if (code) return false; // code arrived → no refund
  return status === "expired" || status === "refunded" || status === "failed";
}

function reasonForStatus(status: OrderStatus): string {
  switch (status) {
    case "expired":
      return "otp_expired";
    case "refunded":
      return "no_sms_received";
    default:
      return "provider_error";
  }
}

/**
 * Batch-poll SMSPool active orders (preferred over per-order /sms/check).
 */
export async function pollSmspoolBatch(): Promise<void> {
  const activeOrders = await smspool.getActiveOrders();
  if (activeOrders.length === 0) return;

  // Find our pending orders matching these active upstream IDs.
  // P1-5: cap the ID list — a huge upstream active set shouldn't build an
  // unbounded IN (...) or materialize every matching row in one tick.
  const upstreamIds = activeOrders.slice(0, 500).map((o) => String(o.id));
  const pendingOrders = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.upstreamProvider, "smspool"),
        inArray(schema.orders.upstreamOrderId, upstreamIds),
        eq(schema.orders.status, "pending"),
      ),
    )
    .orderBy(asc(schema.orders.createdAt))
    .limit(500);

  for (const order of pendingOrders) {
    const active = activeOrders.find((o) => String(o.id) === order.upstreamOrderId);
    if (!active) continue;

    // Map SMSPool active status: 1 = pending (still waiting)
    if (active.status === 1) {
      // Still pending — check if it has a code via batch response
      if (active.code) {
        await markOrderReceived(order, active.code);
      }
      continue;
    }

    // Non-pending active status → reconcile via targeted /sms/check
    try {
      const status = await smspool.getStatus(order.upstreamOrderId!);
      await reconcileOrder(order, status.status, status.code);
    } catch (error) {
      console.error(`[poll-orders] SMSPool check failed for ${order.upstreamOrderId}:`, error);
    }
  }
}

/**
 * Poll HeroSMS pending orders via getStatusV2 (webhook is primary).
 */
export async function pollHeroSms(): Promise<void> {
  // P1-5: oldest-first, bounded per tick — a backlog drains over successive
  // ticks instead of firing unbounded sequential upstream HTTP calls (each
  // with a 10s timeout) in one run.
  const pendingOrders = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.upstreamProvider, "herosms"),
        eq(schema.orders.status, "pending"),
      ),
    )
    .orderBy(asc(schema.orders.createdAt))
    .limit(200);

  for (const order of pendingOrders) {
    try {
      const status = await herosms.getStatus(order.upstreamOrderId!);
      await reconcileOrder(order, status.status, status.code);
    } catch (error) {
      console.error(`[poll-orders] HeroSMS getStatus failed for ${order.upstreamOrderId}:`, error);
    }
  }
}

/**
 * Poll Tiger SMS pending orders via getStatus (webhook is primary).
 */
export async function pollTigerSms(): Promise<void> {
  // P1-5: oldest-first, bounded per tick (see pollHeroSms).
  const pendingOrders = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.upstreamProvider, "tigersms"),
        eq(schema.orders.status, "pending"),
      ),
    )
    .orderBy(asc(schema.orders.createdAt))
    .limit(200);

  for (const order of pendingOrders) {
    try {
      const status = await tigersms.getStatus(order.upstreamOrderId!);
      await reconcileOrder(order, status.status, status.code);
    } catch (error) {
      console.error(`[poll-orders] TigerSMS getStatus failed for ${order.upstreamOrderId}:`, error);
    }
  }
}

/**
 * Mark an order as received (code arrived) AND capture its hold (P0-2):
 * one atomic transaction — status transition is the race lock, wallet math +
 * `capture` ledger entry ride along. A concurrent refund backs off (zero
 * claimed rows) and vice versa.
 */
async function markOrderReceived(order: typeof schema.orders.$inferSelect, code: string): Promise<void> {
  const captured = await captureOrderHold({
    orderId: order.id,
    userId: order.userId,
    amountKobo: order.chargedKobo,
    otpCode: code,
  });

  if (captured) {
    console.log(`[poll-orders] Order ${order.id} received code (hold captured)`);
  }
}

/**
 * Reconcile an order with a polled status. Auto-refund on terminal-without-code.
 */
async function reconcileOrder(
  order: typeof schema.orders.$inferSelect,
  status: OrderStatus,
  code?: string,
): Promise<void> {
  if (status === "received" && code) {
    await markOrderReceived(order, code);
    return;
  }

  if (shouldAutoRefund(status, code)) {
    await autoRefundOrder(order, reasonForStatus(status));
    return;
  }

  // pending or other — no action
}

/**
 * Guaranteed auto-refund: release hold → refund to non-withdrawable wallet.
 * Race lock: never refund an order that is 'received' or 'captured'.
 */
async function autoRefundOrder(order: typeof schema.orders.$inferSelect, reasonCode: string): Promise<boolean> {
  // P2-10: track whether the race lock actually granted the refund — the
  // success log used to fire even when the transaction backed off.
  const refunded = await db.transaction(async (tx) => {
    // Atomic transition: only refund if still pending/canceling
    const updated = await tx
      .update(schema.orders)
      .set({
        status: "refunded",
        reasonCode,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.orders.id, order.id),
          sql`${schema.orders.status} IN ('pending', 'canceling')`,
        ),
      )
      .returning();

    if (updated.length === 0) {
      // Race: SMS arrived first or already terminal — block refund
      console.log(`[poll-orders] Order ${order.id}: race lock blocked auto-refund`);
      return false;
    }

    // Find wallet and release hold
    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.userId, order.userId))
      .for("update");

    if (!wallet) {
      // P1-2 (mistake-hunt): THROW, never return — drizzle COMMITS whenever
      // the callback resolves, so returning here would mark the order
      // refunded without releasing the hold or writing the ledger entry.
      // Throw rolls back; the poller/sweeper retries next tick.
      throw new Error(`[poll-orders] No wallet for user ${order.userId}`);
    }

    // Typed-JS math via .set() — raw sql`${bigintValue}` sends untyped params
    // (PG 42725 "operator is not unique"). Wallet is row-locked FOR UPDATE.
    const held = wallet.heldKobo as bigint;
    const available = wallet.availableKobo as bigint;
    const amount = order.chargedKobo as bigint;
    await tx
      .update(schema.wallets)
      .set({
        heldKobo: held > amount ? held - amount : 0n,
        availableKobo: available + amount,
        updatedAt: new Date(),
      })
      .where(eq(schema.wallets.id, wallet.id));

    await appendLedgerEntry(tx, {
      walletId: wallet.id,
      type: "release",
      amountKobo: order.chargedKobo,
      reasonCode: reasonCode as any,
      referenceId: order.id,
      referenceType: "order",
    });

    return true;
  });

  if (refunded) {
    console.log(`[poll-orders] Order ${order.id} auto-refunded (${reasonCode})`);
  }
  return refunded;
}

/**
 * P1-8: TTL sweeper for stuck pending orders. The worker docs promise
 * "timeout auto-refunds", but no such code existed — orders whose
 * post-dispatch UPDATE failed (no upstream_provider/upstream_order_id, so no
 * poller or webhook can EVER match them) or whose upstream silently never
 * terminated held `held_kobo` forever.
 *
 * Provider hold windows are ~20 min (see OTP_ORDER_EXPIRY_MS in the orders
 * API), so anything still pending/canceling 30 min after creation is refunded
 * through the same race-locked autoRefundOrder path (never a received order).
 */
const STUCK_PENDING_MINUTES = 30;

export async function sweepStuckPendingOrders(): Promise<void> {
  const cutoff = new Date(Date.now() - STUCK_PENDING_MINUTES * 60 * 1000);
  const stuck = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        sql`${schema.orders.status} IN ('pending', 'canceling')`,
        lt(schema.orders.createdAt, cutoff),
      ),
    )
    .orderBy(asc(schema.orders.createdAt))
    .limit(50);

  for (const order of stuck) {
    try {
      // P2-5: only claim "swept + refunded" when the race lock actually
      // granted it (autoRefundOrder returns the boolean now).
      const refunded = await autoRefundOrder(order, "provider_error");
      if (refunded) {
        console.log(
          `[poll-orders] Swept stuck pending order ${order.id} (>${STUCK_PENDING_MINUTES}m, auto-refunded)`,
        );
      }
    } catch (error) {
      console.error(`[poll-orders] Sweep failed for ${order.id}:`, error);
    }
  }
}

/**
 * Run all pollers. Schedule every few seconds for Tiger/HeroSMS,
 * SMSPool batch polling can be slightly less frequent.
 *
 * Returns a stop handle (clears the intervals) for graceful shutdown. The
 * heartbeat is recorded after every run settles — 5s ticks are throttled to
 * ~1 DB write / 30s by recordHeartbeat (status flips write immediately).
 */
export function startPollOrdersWorker(): () => void {
  console.log("[poll-orders] Worker started");

  // P1-4: in-flight guard. Per-order upstream calls carry a 10s timeout each;
  // with a degraded provider a tick can outlive the 5s interval. Without this
  // guard, overlapping runs re-SELECT the same pending rows and re-fire the
  // same upstream calls (rate-limit ban risk + pile-up on wallet rows).
  let inFlight = false;
  const runAll = async () => {
    if (inFlight) return;
    inFlight = true;
    let ok = true;
    let error: unknown;
    try {
      // Promise.allSettled never rejects: the run is ok only when ALL
      // pollers fulfilled. A rejected poller is an error heartbeat.
      const results = await Promise.allSettled([
        pollSmspoolBatch(),
        pollHeroSms(),
        pollTigerSms(),
      ]);
      const failed = results.find(
        (r): r is PromiseRejectedResult => r.status === "rejected",
      );
      if (failed) {
        ok = false;
        error = failed.reason;
        console.error("[poll-orders] Run error:", failed.reason);
      }
    } catch (err) {
      ok = false;
      error = err;
      console.error("[poll-orders] Run error:", err);
    } finally {
      inFlight = false;
    }
    await recordHeartbeat("poll-orders", { ok, error });
    pingHeartbeatUrls("poll-orders", ok);
  };

  // Run immediately, then every 5 seconds
  void runAll();
  const pollTimer = setInterval(() => void runAll(), 5 * 1000);

  // P1-8: stuck-pending sweeper — every 60s (separate cadence; the 5s poll
  // ticks handle live orders, this handles the abandoned ones).
  let sweeping = false;
  const sweep = () => {
    if (sweeping) return;
    sweeping = true;
    sweepStuckPendingOrders()
      .catch((err) => console.error("[poll-orders] Sweep error:", err))
      .finally(() => {
        sweeping = false;
      });
  };
  void sweep();
  const sweepTimer = setInterval(sweep, 60 * 1000);

  return () => {
    clearInterval(pollTimer);
    clearInterval(sweepTimer);
  };
}
