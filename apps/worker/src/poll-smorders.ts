import { db, schema, appendLedgerEntry } from "@allotp/db";
import { eq, and, inArray, sql, asc } from "drizzle-orm";
import {
  JapProvider,
  MoreThanPanelProvider,
  normalizeStatus,
  partialRefundKobo,
  type SmOrderStatus,
  type SmmProvider,
  type SmmProviderName,
} from "@allotp/providers";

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

function isTerminal(status: SmOrderStatus): boolean {
  return status === "Completed" || status === "Partial" || status === "Canceled";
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

  // Group by provider
  const byProvider = new Map<SmmProviderName, typeof pendingOrders>();
  for (const order of pendingOrders) {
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

          await reconcileSmmOrder(order, result.status, result.remains);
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
 * Reconcile a single SMM order with its polled status.
 * - Completed → capture (hold → captured), no refund
 * - Partial → partial refund (refund_kobo = remains * charged / quantity, floor)
 * - Canceled → full refund (release hold)
 */
async function reconcileSmmOrder(
  order: typeof schema.smmOrders.$inferSelect,
  status: SmOrderStatus,
  remains: string,
): Promise<void> {
  if (isTerminal(status)) {
    // Stop polling on final states
  }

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

/** Canceled: full refund (release hold). */
async function fullRefundSmmOrder(
  order: typeof schema.smmOrders.$inferSelect,
  reasonCode: string,
): Promise<void> {
  await db.transaction(async (tx) => {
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

    if (updated.length === 0) return; // race lock

    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.userId, order.userId))
      .for("update");
    if (!wallet) return;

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
  });

  console.log(`[poll-smorders] Order ${order.id} canceled (full refund ${reasonCode})`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function startPollSmmOrdersWorker(): void {
  console.log("[poll-smorders] Worker started");
  // P1-4: in-flight guard — with batched upstream calls + 1s spacing, a slow
  // tick must not stack overlapping runs (duplicate upstream traffic,
  // pile-up on the same wallet rows).
  let inFlight = false;
  const run = () => {
    if (inFlight) return;
    inFlight = true;
    pollSmmOrders()
      .catch((err) => {
        console.error("[poll-smorders] Run error:", err);
      })
      .finally(() => {
        inFlight = false;
      });
  };
  run();
  setInterval(run, 30 * 1000);
}
