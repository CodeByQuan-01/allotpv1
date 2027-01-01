import { db, schema, appendLedgerEntry } from "@allotp/db";
import { eq, and, inArray, sql, asc, lt } from "drizzle-orm";
import {
  JapProvider,
  MoreThanPanelProvider,
  normalizeStatus,
  partialRefundKobo,
  type SmOrderStatus,
  type SmmProvider,
  type SmmProviderName,
} from "@allotp/providers";
import { recordHeartbeat, pingHeartbeatUrls } from "./heartbeat";

/**
 * poll-smorders worker — SMM order status polling.
 *
 * Rate-limit discipline (MoreThanPanel Sept 4, 2026 guidance):
 * - Send requests SEQUENTIALLY where practical
 * - Batch up to 100 IDs inside poll-smm
 * - Space polling batches ~1 second apart
 * - Keep concurrent in-flight requests in single digits
 * - Stop polling immediately on final states (Completed, Partial, Canceled)
 * - Back off on stagnant orders
 *
 * cancel: 1 = request ACCEPTED, not refunded — poll until settled as
 * Canceled (full refund) or Partial (refund remains).
 *
 * Partial refund math (integer kobo only):
 *   refund_kobo = (BigInt(remains) * BigInt(charged_kobo)) / BigInt(quantity)
 *   floor integer division; verify 0 <= remains <= quantity.
 */

const providers: Record<SmmProviderName, SmmProvider> = {
  jap: new JapProvider(),
  morethanpanel: new MoreThanPanelProvider(),
};

const BATCH_SIZE = 100; // batch cap
const BATCH_SPACING_MS = 1_000; // ~1 second apart
const STAGNANT_THRESHOLD_MIN = 60; // back off orders stagnant > 60 min

// P2-9: stagnant-order backoff. Orders whose upstream hasn't updated in
// > STAGNANT_THRESHOLD_MIN are re-polled only every STAGNANT_POLL_INTERVAL_MS
// instead of every 30s tick; fresh orders keep the full 30s cadence.
const STAGNANT_POLL_INTERVAL_MS = 10 * 60 * 1000;
/** Bound the in-memory tracking map so a long-lived worker can't grow it forever. */
const MAX_TRACKED_ORDERS = 5_000;

/** Last time each order was actually polled (order id → epoch ms). Bounded. */
const lastPolledAtMs = new Map<string, number>();

function isTerminal(status: SmOrderStatus): boolean {
  return status === "Completed" || status === "Partial" || status === "Canceled";
}

/** True when the order row hasn't moved upstream for longer than the threshold. */
export function isOrderStagnant(updatedAt: Date, nowMs: number): boolean {
  return nowMs - updatedAt.getTime() > STAGNANT_THRESHOLD_MIN * 60_000;
}

/**
 * Decide whether an order should be polled on this tick. Fresh orders always
 * pass; stagnant orders pass at most once per STAGNANT_POLL_INTERVAL_MS.
 * Records the poll timestamp whenever it returns true.
 */
export function shouldPollOrder(
  order: { id: string; updatedAt: Date },
  nowMs: number = Date.now(),
): boolean {
  if (!isOrderStagnant(order.updatedAt, nowMs)) return true;
  const last = lastPolledAtMs.get(order.id);
  if (last !== undefined && nowMs - last < STAGNANT_POLL_INTERVAL_MS) {
    return false; // stagnant + recently polled — back off
  }
  rememberPolled(order.id, nowMs);
  return true;
}

/** Drop cadence tracking for an order that settled (terminal status). */
export function forgetPolledOrder(orderId: string): void {
  lastPolledAtMs.delete(orderId);
}

/** Test seam: reset all backoff state. */
export function resetStagnantBackoff(): void {
  lastPolledAtMs.clear();
}

function rememberPolled(orderId: string, nowMs: number): void {
  lastPolledAtMs.set(orderId, nowMs);
  // Bound the map: evict oldest-inserted entries when over capacity.
  if (lastPolledAtMs.size > MAX_TRACKED_ORDERS) {
    const overflow = lastPolledAtMs.size - MAX_TRACKED_ORDERS;
    const keys = lastPolledAtMs.keys();
    for (let i = 0; i < overflow; i++) {
      const key = keys.next().value;
      if (key === undefined) break;
      lastPolledAtMs.delete(key);
    }
  }
}

/**
 * Poll all non-terminal SMM orders, batched by provider.
 */
export async function pollSmmOrders(): Promise<void> {
  // P1-5: oldest-first, bounded per tick — a >100-order backlog with 1s
  // inter-batch spacing can exceed the 30s interval; LIMIT keeps each tick's
  // work bounded and the backlog drains over successive ticks.
  const pendingOrders = await db
    .select()
    .from(schema.smmOrders)
    .where(
      and(
        sql`${schema.smmOrders.status} IN ('pending', 'in_progress', 'processing')`,
        sql`${schema.smmOrders.needsReconcile} = FALSE`,
      ),
    )
    .orderBy(asc(schema.smmOrders.createdAt))
    .limit(500);

  if (pendingOrders.length === 0) return;

  // P2-9: stagnant backoff — orders upstream hasn't updated in > 60 min are
  // re-polled every 10 min instead of every 30s tick (fresh orders unaffected).
  const pollableOrders = pendingOrders.filter((o) => shouldPollOrder(o));
  if (pollableOrders.length === 0) return;

  // Group by provider
  const byProvider = new Map<SmmProviderName, typeof pollableOrders>();
  for (const order of pollableOrders) {
    const provider = order.provider as SmmProviderName | null;
    if (!provider || !providers[provider]) continue;
    const list = byProvider.get(provider) ?? [];
    list.push(order);
    byProvider.set(provider, list);
  }

  // Process each provider SEQUENTIALLY (single-digit concurrency)
  for (const [providerName, orders] of byProvider) {
    const provider = providers[providerName];

    // Batch into groups of 100 (batch cap)
    for (let i = 0; i < orders.length; i += BATCH_SIZE) {
      const batch = orders.slice(i, i + BATCH_SIZE);

      // Use the panel's numeric upstream order ID (stored by dispatch)
      const upstreamIds = batch
        .map((o) => ({ order: o, upstreamId: o.upstreamOrderId ? Number(o.upstreamOrderId) : null }))
        .filter((x): x is { order: typeof batch[0]; upstreamId: number } => x.upstreamId !== null);

      if (upstreamIds.length === 0) continue;

      try {
        const batchResults = await provider.getBatchStatus(
          upstreamIds.map((x) => x.upstreamId),
        );

        for (const { order, upstreamId } of upstreamIds) {
          const result = batchResults[String(upstreamId)];
          // Per-item inline { error } — skip that item, never abort the whole batch
          if (!result || "error" in result) continue;

          await reconcileSmmOrder(
            order,
            result.status,
            result.remains,
            result.startCount,
          );
        }
      } catch (error) {
        console.error(`[poll-smorders] ${providerName} batch poll failed:`, error);
      }

      // Space polling batches ~1 second apart
      if (i + BATCH_SIZE < orders.length) {
        await sleep(BATCH_SPACING_MS);
      }
    }
  }
}

/**
 * Persist provider-reported progress (BACKEND-ISSUES #11).
 *
 * CHANGE-ONLY writes: a value is written only when it differs from what the
 * row already holds. That keeps `updated_at` meaningful for the stagnant
 * backoff (a panel reporting the same numbers every tick IS stagnant and
 * must keep backing off) and avoids pointless writes on the 30s cadence.
 * Malformed progress values are skipped — a bad string must never kill the
 * batch item or the tick.
 */
async function persistSmmProgress(
  order: typeof schema.smmOrders.$inferSelect,
  startCount: string | undefined,
  remains: string | undefined,
): Promise<void> {
  const updates: Partial<typeof schema.smmOrders.$inferSelect> = {};
  try {
    if (startCount !== undefined && startCount !== "") {
      const sc = BigInt(startCount);
      if (order.startCount === null || order.startCount !== sc) {
        updates.startCount = sc;
      }
    }
    if (remains !== undefined && remains !== "") {
      const rm = BigInt(remains);
      if (order.remains === null || order.remains !== rm) {
        updates.remains = rm;
      }
    }
  } catch {
    return; // non-numeric progress from the panel — ignore this tick
  }

  if (Object.keys(updates).length === 0) return;

  try {
    await db
      .update(schema.smmOrders)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(schema.smmOrders.id, order.id));
  } catch (error) {
    console.error(
      `[poll-smorders] progress persist failed for ${order.id}:`,
      error,
    );
  }
}

/**
 * Reconcile a single SMM order with its polled status.
 * - Completed → capture (hold → captured), no refund
 * - Partial → partial refund (refund_kobo = remains * charged / quantity, floor)
 * - Canceled → full refund (release hold)
 * All statuses first persist reported progress (#11).
 */
async function reconcileSmmOrder(
  order: typeof schema.smmOrders.$inferSelect,
  status: SmOrderStatus,
  remains: string,
  startCount?: string,
): Promise<void> {
  if (isTerminal(status)) {
    // Stop polling on final states: drop the order's cadence tracking so the
    // bounded map doesn't retain entries for settled orders.
    forgetPolledOrder(order.id);
  }

  // BACKEND-ISSUES #11: persist the progress the provider reports
  // (start_count / remains) so GET /api/smm-orders can drive a real
  // determinate progress bar (delivered = quantity - remains). Previously
  // nothing ever wrote start_count and `remains` was only written on
  // Partial reconciliation, so in-flight orders always showed the
  // indeterminate bar.
  await persistSmmProgress(order, startCount, remains);

  switch (status) {
    case "Completed":
      await captureSmmOrder(order);
      break;
    case "Partial":
      await partialRefundSmmOrder(order, remains);
      break;
    case "Canceled":
      await fullRefundSmmOrder(order, "smm_canceled");
      break;
    default:
      // Pending / In progress / Processing — no action, keep polling
      break;
  }
}

/** Completed: capture the hold (hold → captured). No refund. */
async function captureSmmOrder(order: typeof schema.smmOrders.$inferSelect): Promise<void> {
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(schema.smmOrders)
      .set({ status: "completed", updatedAt: new Date() })
      .where(
        and(
          eq(schema.smmOrders.id, order.id),
          sql`${schema.smmOrders.status} NOT IN ('completed', 'partial', 'canceled', 'refunded', 'released')`,
        ),
      )
      .returning();

    if (updated.length === 0) return; // race lock

    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.userId, order.userId))
      .for("update");
    if (!wallet) return;

    // Move held → captured (reduce held; held is no longer outstanding).
    // Typed-JS math via .set() — raw sql`${bigintValue}` sends untyped params
    // (PG 42725 "operator is not unique"). Wallet is row-locked FOR UPDATE.
    const held = wallet.heldKobo as bigint;
    const amount = order.chargedKobo as bigint;
    await tx
      .update(schema.wallets)
      .set({
        heldKobo: held > amount ? held - amount : 0n,
        updatedAt: new Date(),
      })
      .where(eq(schema.wallets.id, wallet.id));

    await appendLedgerEntry(tx, {
      walletId: wallet.id,
      type: "capture",
      amountKobo: order.chargedKobo,
      referenceId: order.id,
      referenceType: "smm_order",
    });
  });

  console.log(`[poll-smorders] Order ${order.id} completed (captured)`);
}

/** Partial: refund_kobo = (remains * charged_kobo) / quantity (floor). */
async function partialRefundSmmOrder(
  order: typeof schema.smmOrders.$inferSelect,
  remains: string,
): Promise<void> {
  const remainsBig = BigInt(remains || "0");
  const quantity = order.quantity;
  const chargedKobo = order.chargedKobo;

  // Verify 0 <= remains <= quantity
  if (remainsBig < 0n || remainsBig > quantity) {
    console.error(
      `[poll-smorders] Order ${order.id}: remains (${remainsBig}) out of range [0, ${quantity}] — marking needs_reconcile`,
    );
    await db
      .update(schema.smmOrders)
      .set({ status: "needs_reconcile", needsReconcile: true, updatedAt: new Date() })
      .where(eq(schema.smmOrders.id, order.id));
    return;
  }

  const refundKobo = partialRefundKobo(remainsBig, chargedKobo, quantity);

  await db.transaction(async (tx) => {
    const updated = await tx
      .update(schema.smmOrders)
      .set({
        status: "partial",
        remains: remainsBig,
        refundedKobo: refundKobo,
        reasonCode: "smm_partial",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.smmOrders.id, order.id),
          sql`${schema.smmOrders.status} NOT IN ('completed', 'partial', 'canceled', 'refunded', 'released')`,
        ),
      )
      .returning();

    if (updated.length === 0) return; // race lock

    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.userId, order.userId))
      .for("update");
    if (!wallet) return;

    // Release the full hold, then refund the partial amount to available.
    // Typed-JS math via .set() (raw sql`${bigintValue}` → PG 42725). Wallet
    // is row-locked FOR UPDATE.
    const held = wallet.heldKobo as bigint;
    const available = wallet.availableKobo as bigint;
    await tx
      .update(schema.wallets)
      .set({
        heldKobo: held > chargedKobo ? held - chargedKobo : 0n,
        availableKobo: available + refundKobo,
        updatedAt: new Date(),
      })
      .where(eq(schema.wallets.id, wallet.id));

    // Capture the non-refunded portion + release the refunded portion
    const capturedPortion = chargedKobo - refundKobo;
    if (capturedPortion > 0n) {
      await appendLedgerEntry(tx, {
        walletId: wallet.id,
        type: "capture",
        amountKobo: capturedPortion,
        referenceId: order.id,
        referenceType: "smm_order",
      });
    }
    if (refundKobo > 0n) {
      await appendLedgerEntry(tx, {
        walletId: wallet.id,
        type: "refund",
        amountKobo: refundKobo,
        reasonCode: "smm_partial",
        referenceId: order.id,
        referenceType: "smm_order",
      });
    }
  });

  console.log(
    `[poll-smorders] Order ${order.id} partial: refunded ${refundKobo} kobo (remains ${remains}/${quantity})`,
  );
}

/**
 * Canceled: full refund (release hold). Returns whether the race lock
 * actually granted the refund (P2-5 pattern — callers must not claim a
 * refund the transaction backed off on).
 */
async function fullRefundSmmOrder(
  order: typeof schema.smmOrders.$inferSelect,
  reasonCode: string,
): Promise<boolean> {
  const refunded = await db.transaction(async (tx) => {
    const updated = await tx
      .update(schema.smmOrders)
      .set({
        status: "canceled",
        reasonCode,
        refundedKobo: order.chargedKobo,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.smmOrders.id, order.id),
          sql`${schema.smmOrders.status} NOT IN ('completed', 'partial', 'canceled', 'refunded', 'released')`,
        ),
      )
      .returning();

    if (updated.length === 0) return false; // race lock

    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.userId, order.userId))
      .for("update");
    if (!wallet) return false;

    // Typed-JS math via .set() (raw sql`${bigintValue}` → PG 42725). Wallet
    // is row-locked FOR UPDATE.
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
      type: "refund",
      amountKobo: order.chargedKobo,
      reasonCode: reasonCode as any,
      referenceId: order.id,
      referenceType: "smm_order",
    });

    return true;
  });

  if (refunded) {
    console.log(
      `[poll-smorders] Order ${order.id} canceled (full refund ${reasonCode})`,
    );
  }
  return refunded;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * P1-8 case (b): TTL sweeper for SMM orders stuck without a provider.
 *
 * Orders whose dispatch died BEFORE provider assignment (provider IS NULL)
 * can never be matched by pollSmmOrders — the batch poll groups by provider
 * and skips provider-less rows, and no webhook will ever fire for an order
 * the panel never received. Without this sweeper they hold `held_kobo`
 * forever. Anything still pending/in_progress/processing 30 min after
 * creation with no provider is refunded in full through the same
 * race-locked fullRefundSmmOrder path.
 *
 * needs_reconcile orders are deliberately EXCLUDED — those await manual
 * Overwatch resolution, not an automated refund.
 */
const STUCK_SMM_MINUTES = 30;

export async function sweepStuckSmmOrders(): Promise<void> {
  const cutoff = new Date(Date.now() - STUCK_SMM_MINUTES * 60 * 1000);
  const stuck = await db
    .select()
    .from(schema.smmOrders)
    .where(
      and(
        sql`${schema.smmOrders.status} IN ('pending', 'in_progress', 'processing')`,
        sql`${schema.smmOrders.provider} IS NULL`,
        sql`${schema.smmOrders.needsReconcile} = FALSE`,
        lt(schema.smmOrders.createdAt, cutoff),
      ),
    )
    .orderBy(asc(schema.smmOrders.createdAt))
    .limit(50);

  for (const order of stuck) {
    try {
      // provider_error is in the ledger reason-code list (schema.ts) and is
      // the same code poll-orders' stuck-pending sweeper uses for the
      // dispatch-died case — no new codes invented.
      const refunded = await fullRefundSmmOrder(order, "provider_error");
      if (refunded) {
        console.log(
          `[poll-smorders] Swept stuck SMM order ${order.id} (no provider, >${STUCK_SMM_MINUTES}m, auto-refunded)`,
        );
      }
    } catch (error) {
      console.error(`[poll-smorders] SMM sweep failed for ${order.id}:`, error);
    }
  }
}

/**
 * Start the SMM orders worker. Returns a stop handle (clears the intervals)
 * for graceful shutdown. The heartbeat is recorded after every run settles —
 * 30s ticks are throttled to ~1 DB write / 30s by recordHeartbeat (status
 * flips write immediately).
 */
export function startPollSmmOrdersWorker(): () => void {
  console.log("[poll-smorders] Worker started");
  // P1-4: in-flight guard — with batched upstream calls + 1s spacing, a slow
  // tick must not stack overlapping runs (duplicate upstream traffic,
  // pile-up on the same wallet rows).
  let inFlight = false;
  const run = async () => {
    if (inFlight) return;
    inFlight = true;
    let ok = true;
    let error: unknown;
    try {
      await pollSmmOrders();
    } catch (err) {
      ok = false;
      error = err;
      console.error("[poll-smorders] Run error:", err);
    } finally {
      inFlight = false;
    }
    await recordHeartbeat("poll-smorders", { ok, error });
    pingHeartbeatUrls("poll-smorders", ok);
  };
  void run();
  const pollTimer = setInterval(() => void run(), 30 * 1000);

  // P1-8 case (b): stuck-no-provider sweeper — every 60s (separate cadence;
  // the 30s poll ticks handle live orders, this handles the orphaned ones).
  let sweeping = false;
  const sweep = () => {
    if (sweeping) return;
    sweeping = true;
    sweepStuckSmmOrders()
      .catch((err) => console.error("[poll-smorders] SMM sweep error:", err))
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
