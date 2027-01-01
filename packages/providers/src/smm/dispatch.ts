import { db, schema, appendLedgerEntry } from "@allotp/db";
import { eq, sql, and } from "drizzle-orm";
import {
  type SmmProvider,
  type SmmProviderName,
  SmProviderError,
  SMM_FAILOVER_ERRORS,
  SMM_WATERFALL,
  orderCostMicroUsd,
  landedCostKobo,
  costGuardOk,
} from "./types";
import { JapProvider } from "./jap";
import { MoreThanPanelProvider } from "./morethanpanel";
import { normalizeLink, validatePlatformUrl } from "./link";

/**
 * SMM order dispatch service.
 *
 * No Failover After Dispatch / Timeout & Funding Discipline:
 * - NEVER fail over to SMM-B once an upstream order ID is returned OR after a
 *   mid-flight timeout on action=add (no idempotency key — mark needs_reconcile
 *   instead).
 * - Pre-dispatch failovers (SMM-A → SMM-B) are allowed ONLY on pre-flight
 *   balance cutoff, circuit breaker cooldown, or explicit pre-order refusal
 *   (e.g., Incorrect service ID / Not enough funds on balance), subject to the
 *   85% cost guard.
 *
 * Purchase flow: hold on order creation → capture on delivery → release/refund
 * on failure (smm_canceled / smm_partial).
 */

export interface SmDispatchParams {
  userId: string;
  walletId: string;
  metric: string;
  link: string; // raw target URL
  quantity: number;
  /**
   * Curated catalog service UUID (smm_services.id). Persisted on the order
   * so GET /api/smm-orders can resolve `serviceName` via left-join — the
   * INSERT used to omit it (BACKEND-ISSUES #10), leaving the column NULL
   * forever. Optional for backward compat with test harnesses; the route
   * always passes it.
   */
  smmServiceId?: string;
  /** Resolved service for SMM-A (JAP). */
  japServiceId: number;
  japRateMicroUsd: bigint;
  /** Resolved service for SMM-B (MoreThanPanel). */
  moreThanPanelServiceId: number;
  moreThanPanelRateMicroUsd: bigint;
  fxRateMicroNgN: bigint;
  spreadBps: number;
  pricingTier: string;
  pricingRuleId?: string;
  flatFeeKobo: bigint;
  markupBps: number;
  providers?: Record<SmmProviderName, SmmProvider>;
}

export interface SmDispatchResult {
  orderId: string;
  provider: SmmProviderName;
  upstreamOrderId: number;
  quantity: number;
  chargedKobo: string;
  landedCostKobo: string;
}

export function buildDefaultSmmProviders(): Record<SmmProviderName, SmmProvider> {
  return {
    jap: new JapProvider(),
    morethanpanel: new MoreThanPanelProvider(),
  };
}

export type SmDispatchErrorType = "duplicate_in_flight";

/**
 * Typed dispatch-level error — distinct from upstream provider errors
 * (SmProviderError). API routes switch on `type`, never on message text.
 */
export class SmDispatchError extends Error {
  constructor(
    public readonly type: SmDispatchErrorType,
    message: string,
  ) {
    super(message);
    this.name = "SmDispatchError";
  }
}

/**
 * Read the set of SMM providers disabled via Overwatch (provider_settings).
 * Fail-open: if the table is unreachable, treat all as enabled.
 */
async function getDisabledSmmProviders(): Promise<Set<string>> {
  try {
    const rows = await db
      .select({
        provider: schema.providerSettings.provider,
        isEnabled: schema.providerSettings.isEnabled,
      })
      .from(schema.providerSettings);
    return new Set(rows.filter((r) => !r.isEnabled).map((r) => r.provider));
  } catch {
    return new Set();
  }
}

/**
 * Create an SMM order, place a hold, validate the link, and dispatch through
 * the SMM-A → SMM-B waterfall (pre-dispatch failover only).
 */
export async function dispatchSmmOrder(
  params: SmDispatchParams,
): Promise<SmDispatchResult> {
  const providers = params.providers ?? buildDefaultSmmProviders();

  // --- Validate link (strict https + platform pattern) ---
  const normalized = normalizeLink(params.link);
  if (!normalized.ok) {
    throw new SmProviderError("incorrect_request", `Invalid link: ${normalized.reason}`, 400);
  }
  const platformCheck = validatePlatformUrl(params.link, params.metric);
  if (!platformCheck.ok) {
    throw new SmProviderError("incorrect_request", `Link validation failed: ${platformCheck.reason}`, 400);
  }

  // --- Reject overlapping orders (same normalized URL + metric, active) ---
  // Fast-path check ONLY — this is check-then-act and two concurrent orders
  // can both pass it (P2-18). The authoritative re-run happens inside the
  // hold transaction below, under a pg_advisory_xact_lock.
  const overlapping = await db
    .select({ id: schema.smmOrders.id })
    .from(schema.smmOrders)
    .where(
      and(
        eq(schema.smmOrders.linkNormalized, normalized.normalized),
        eq(schema.smmOrders.metric, params.metric),
        sql`${schema.smmOrders.status} NOT IN ('completed', 'partial', 'canceled', 'refunded', 'released')`,
      ),
    )
    .limit(1);

  if (overlapping.length > 0) {
    throw new SmProviderError(
      "incorrect_request",
      "An active order already exists for this link + metric (overlapping orders are non-refundable)",
      409,
    );
  }

  // --- Compute pricing (micro-USD → kobo, pure BigInt) ---
  // Use SMM-A (JAP) rate for the primary pricing snapshot; cost guard applies.
  const costMicroUsd = orderCostMicroUsd(params.japRateMicroUsd, BigInt(params.quantity));
  const landedCost = landedCostKobo(costMicroUsd, params.fxRateMicroNgN);

  // Stacked profit markup: raw_retail = landed + flat_fee + divCeil(landed * markup_bps, 10000)
  const rawRetailKobo =
    landedCost + params.flatFeeKobo + ((landedCost * BigInt(params.markupBps) + 9999n) / 10000n);
  // Round up to rounding step (default ₦50 = 5000 kobo for smm premium, ₦10 for standard)
  const roundingStep = params.pricingTier === "premium" ? 5000n : 1000n;
  const chargedKobo = ((rawRetailKobo + roundingStep - 1n) / roundingStep) * roundingStep;

  // --- 83% cost guard ---
  if (!costGuardOk(landedCost, chargedKobo)) {
    throw new SmProviderError(
      "incorrect_request",
      `Cost guard failed: landed ${landedCost} kobo exceeds 83% of charged ${chargedKobo} kobo`,
      422,
    );
  }

  // --- Create order + place hold in a single transaction with row lock ---
  const { orderId } = await db.transaction(async (tx) => {
    // P2-18: serialize the duplicate check for this dispatch scope. The lock
    // key covers EXACTLY the overlap-check scope (metric + normalized link —
    // the check is global, not per-user, so locking per user would leave a
    // cross-user race). hashtext collisions only cause brief extra
    // serialization. Lock order is consistent everywhere: advisory lock
    // FIRST, then the wallet row lock (FOR UPDATE) — no deadlock possible.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`${params.metric}|${normalized.normalized}`}))`,
    );

    // Re-run the in-flight overlap check UNDER the advisory lock (P2-18):
    // any concurrent duplicate that got here first has committed by now.
    const inFlightDuplicate = await tx
      .select({ id: schema.smmOrders.id })
      .from(schema.smmOrders)
      .where(
        and(
          eq(schema.smmOrders.linkNormalized, normalized.normalized),
          eq(schema.smmOrders.metric, params.metric),
          sql`${schema.smmOrders.status} NOT IN ('completed', 'partial', 'canceled', 'refunded', 'released')`,
        ),
      )
      .limit(1);

    if (inFlightDuplicate.length > 0) {
      throw new SmDispatchError(
        "duplicate_in_flight",
        "An active order already exists for this link + metric (overlapping orders are non-refundable)",
      );
    }

    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.id, params.walletId))
      .for("update");

    if (!wallet) {
      throw new SmProviderError("unknown", "Wallet not found", 404);
    }
    const available = wallet.availableKobo as bigint;
    if (available < chargedKobo) {
      throw new SmProviderError("not_enough_funds", "Insufficient wallet balance", 402);
    }

    await tx
      .update(schema.wallets)
      .set({
        availableKobo: available - chargedKobo,
        heldKobo: (wallet.heldKobo as bigint) + chargedKobo,
        updatedAt: new Date(),
      })
      .where(eq(schema.wallets.id, params.walletId));

    await appendLedgerEntry(tx, {
      walletId: params.walletId,
      type: "hold",
      amountKobo: chargedKobo,
      referenceType: "smm_order",
    });

    const [order] = await tx
      .insert(schema.smmOrders)
      .values({
        userId: params.userId,
        status: "pending",
        metric: params.metric,
        smmServiceId: params.smmServiceId ?? null, // BACKEND-ISSUES #10
        link: params.link,
        linkNormalized: normalized.normalized,
        quantity: BigInt(params.quantity),
        rateMicroUsd: params.japRateMicroUsd,
        upstreamCurrency: "usd",
        fxRateMicroNgN: params.fxRateMicroNgN,
        spreadBps: params.spreadBps,
        pricingTier: params.pricingTier,
        pricingRuleId: params.pricingRuleId ?? null,
        flatFeeKobo: params.flatFeeKobo,
        markupBps: params.markupBps,
        landedCostKobo: landedCost,
        chargedKobo,
      })
      .returning({ id: schema.smmOrders.id });

    return { orderId: order.id };
  });

  // --- Dispatch through SMM-A → SMM-B waterfall (pre-dispatch only) ---
  let dispatched: { provider: SmmProviderName; orderId: number } | null = null;
  let lastError: unknown = null;

  // Overwatch provider toggles: skip SMM providers disabled in provider_settings.
  const disabledSmm = await getDisabledSmmProviders();

  for (let i = 0; i < SMM_WATERFALL.length; i++) {
    const name = SMM_WATERFALL[i];
    const provider = providers[name];
    const serviceId =
      name === "jap" ? params.japServiceId : params.moreThanPanelServiceId;

    // Pre-flight: Overwatch enable/disable toggle
    if (disabledSmm.has(name)) {
      if (i < SMM_WATERFALL.length - 1) continue; // fail over to next tier
      // Last tier disabled — release hold and surface the error
      await releaseSmHold(orderId, params.walletId, chargedKobo, "provider_error");
      throw new SmProviderError("unknown", `SMM provider ${name} is disabled and no fallback is available`, undefined, name);
    }

    try {
      const result = await provider.add({
        service: serviceId,
        quantity: params.quantity,
        link: params.link,
      });
      // Upstream order ID returned — NEVER fail over after this point.
      dispatched = { provider: name, orderId: result.orderId };
      break;
    } catch (error) {
      lastError = error;

      const isFailoverError =
        error instanceof SmProviderError && SMM_FAILOVER_ERRORS.has(error.type);

      // Mid-flight timeout on action=add: NO idempotency key — mark
      // needs_reconcile instead of failing over (order may have been placed).
      if (error instanceof SmProviderError && error.type === "timeout") {
        await markNeedsReconcile(orderId);
        throw error;
      }

      if (!isFailoverError || i === SMM_WATERFALL.length - 1) {
        // Non-failover error or last tier — release hold and rethrow
        await releaseSmHold(orderId, params.walletId, chargedKobo, "provider_error");
        throw error;
      }
      // Pre-dispatch failover: no upstream order ID yet — safe to try next tier
    }
  }

  if (!dispatched) {
    await releaseSmHold(orderId, params.walletId, chargedKobo, "provider_error");
    throw lastError ?? new SmProviderError("unknown", "SMM waterfall exhausted", undefined);
  }

  // --- Record upstream provider + order id ---
  await db
    .update(schema.smmOrders)
    .set({
      provider: dispatched.provider,
      serviceId:
        dispatched.provider === "jap" ? params.japServiceId : params.moreThanPanelServiceId,
      upstreamOrderId: BigInt(dispatched.orderId),
      chargeMicroUsd: costMicroUsd,
      updatedAt: new Date(),
    })
    .where(eq(schema.smmOrders.id, orderId));

  return {
    orderId,
    provider: dispatched.provider,
    upstreamOrderId: dispatched.orderId,
    quantity: params.quantity,
    chargedKobo: chargedKobo.toString(),
    landedCostKobo: landedCost.toString(),
  };
}

/** Mark an order needs_reconcile (mid-flight timeout, no idempotency key). */
async function markNeedsReconcile(orderId: string): Promise<void> {
  await db
    .update(schema.smmOrders)
    .set({
      status: "needs_reconcile",
      needsReconcile: true,
      updatedAt: new Date(),
    })
    .where(eq(schema.smmOrders.id, orderId));
}

/** Release a hold and refund to the non-withdrawable wallet. */
async function releaseSmHold(
  orderId: string,
  walletId: string,
  amountKobo: bigint,
  reasonCode: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.id, walletId))
      .for("update");
    if (!wallet) return;

    // Typed-JS math via .set() — raw sql`${bigintValue}` sends untyped params
    // (PG 42725 "operator is not unique"). Wallet is row-locked FOR UPDATE.
    const held = wallet.heldKobo as bigint;
    const available = wallet.availableKobo as bigint;
    await tx
      .update(schema.wallets)
      .set({
        heldKobo: held > amountKobo ? held - amountKobo : 0n,
        availableKobo: available + amountKobo,
        updatedAt: new Date(),
      })
      .where(eq(schema.wallets.id, walletId));

    await appendLedgerEntry(tx, {
      walletId,
      type: "release",
      amountKobo,
      reasonCode: reasonCode as any,
      referenceId: orderId,
      referenceType: "smm_order",
    });

    await tx
      .update(schema.smmOrders)
      .set({
        status: "released",
        reasonCode,
        refundedKobo: amountKobo,
        updatedAt: new Date(),
      })
      .where(eq(schema.smmOrders.id, orderId));
  });
}
