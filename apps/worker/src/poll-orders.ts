import { db, schema, appendLedgerEntry } from "@allotp/db";
import { eq, and, inArray, sql } from "drizzle-orm";
import {
  SmsPoolProvider,
  HeroSmsProvider,
  TigerSmsProvider,
  type OrderStatus,
} from "@allotp/providers";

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

  // Find our pending orders matching these active upstream IDs
  const upstreamIds = activeOrders.map((o) => String(o.id));
  const pendingOrders = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.upstreamProvider, "smspool"),
        inArray(schema.orders.upstreamOrderId, upstreamIds),
        eq(schema.orders.status, "pending"),
      ),
    );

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
  const pendingOrders = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.upstreamProvider, "herosms"),
        eq(schema.orders.status, "pending"),
      ),
    );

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
  const pendingOrders = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.upstreamProvider, "tigersms"),
        eq(schema.orders.status, "pending"),
      ),
    );

  for (const order of pendingOrders) {
    try {
      const status = await tigersms.getStatus(order.upstreamOrderId!);
      await reconcileOrder(order, status.status, status.code);
    } catch (error) {
      console.error(`[poll-orders] TigerSMS getStatus failed for ${order.upstreamOrderId}:`, error);
    }
  }
}

/** Mark an order as received (code arrived). Atomic race lock. */
async function markOrderReceived(order: typeof schema.orders.$inferSelect, code: string): Promise<void> {
  const result = await db
    .update(schema.orders)
    .set({
      status: "received",
      otpCode: code,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.orders.id, order.id),
        eq(schema.orders.status, "pending"), // race lock: only if still pending
      ),
    )
    .returning();

  if (result.length > 0) {
    console.log(`[poll-orders] Order ${order.id} received code`);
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
async function autoRefundOrder(order: typeof schema.orders.$inferSelect, reasonCode: string): Promise<void> {
  await db.transaction(async (tx) => {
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
      return;
    }

    // Find wallet and release hold
    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.userId, order.userId))
      .for("update");

    if (!wallet) {
      console.error(`[poll-orders] No wallet for user ${order.userId}`);
      return;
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
  });

  console.log(`[poll-orders] Order ${order.id} auto-refunded (${reasonCode})`);
}

/**
 * Run all pollers. Schedule every few seconds for Tiger/HeroSMS,
 * SMSPool batch polling can be slightly less frequent.
 */
export function startPollOrdersWorker(): void {
  console.log("[poll-orders] Worker started");

  const runAll = async () => {
    try {
      await Promise.allSettled([
        pollSmspoolBatch(),
        pollHeroSms(),
        pollTigerSms(),
      ]);
    } catch (error) {
      console.error("[poll-orders] Run error:", error);
    }
  };

  // Run immediately, then every 5 seconds
  runAll();
  setInterval(runAll, 5 * 1000);
}
