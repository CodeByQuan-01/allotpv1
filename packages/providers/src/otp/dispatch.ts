import { db, schema, appendLedgerEntry } from "@allotp/db";
import { eq, sql } from "drizzle-orm";
import {
  type OtpProvider,
  type OtpProviderName,
  type BuyNumberParams,
  ProviderError,
  OTP_WATERFALL,
} from "./types";
import { routeThroughWaterfall, type FailoverHop } from "./waterfall";
import { HeroSmsProvider } from "./herosms";
import { TigerSmsProvider } from "./tigersms";
import { SmsPoolProvider } from "./smspool";

/**
 * Order dispatch service.
 *
 * Purchase flow (from AGENTS.md §1):
 *   hold on order creation → capture on delivery → release/refund on failure.
 *
 * Every dispatch:
 * 1. Places a hold (available_kobo → held_kobo) in a single transaction.
 * 2. Routes through the 3-tier waterfall (pre-dispatch failover only).
 * 3. On success: records upstream provider + order id, sets dispatchedAt.
 * 4. On pre-dispatch failure: releases the hold (refund to wallet).
 *
 * Balance check + debit execute in a single Postgres transaction with a row
 * lock (SELECT ... FOR UPDATE) so concurrent clicks cannot double-spend.
 */

export interface DispatchResult {
  orderId: string;
  provider: OtpProviderName;
  upstreamOrderId: string;
  phoneNumber: string;
  costMinor: number;
  hops: FailoverHop[];
}

export function buildDefaultProviders(): Record<OtpProviderName, OtpProvider> {
  return {
    herosms: new HeroSmsProvider(),
    tigersms: new TigerSmsProvider(),
    smspool: new SmsPoolProvider(),
  };
}

/**
 * Create an order, place a hold, and dispatch through the waterfall.
 * Returns the dispatched order or throws with the hold released.
 */
export async function dispatchOtpOrder(params: {
  userId: string;
  walletId: string;
  chargedKobo: bigint;
  landedCostKobo: bigint;
  upstreamCostMinor: number; // integer USD cents
  upstreamCurrency: string;
  fxRateMicroNgN: bigint;
  spreadBps: number;
  pricingTier: string;
  pricingRuleId?: string;
  flatFeeKobo: bigint;
  markupBps: number;
  buyParams: BuyNumberParams;
  providers?: Record<OtpProviderName, OtpProvider>;
}): Promise<DispatchResult> {
  const providers = params.providers ?? buildDefaultProviders();

  // --- Step 1: Create order + place hold in a single transaction with row lock ---
  const { orderId } = await db.transaction(async (tx) => {
    // Row lock on the wallet (SELECT ... FOR UPDATE)
    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.id, params.walletId))
      .for("update");

    if (!wallet) {
      throw new ProviderError("unknown", "Wallet not found", 404);
    }

    const available = wallet.availableKobo as bigint;
    if (available < params.chargedKobo) {
      throw new ProviderError("BALANCE_ERROR", "Insufficient wallet balance", 402);
    }

    // Debit available → held (the hold)
    await tx
      .update(schema.wallets)
      .set({
        availableKobo: available - params.chargedKobo,
        heldKobo: (wallet.heldKobo as bigint) + params.chargedKobo,
        updatedAt: new Date(),
      })
      .where(eq(schema.wallets.id, params.walletId));

    // Append hold ledger entry
    await appendLedgerEntry(tx, {
      walletId: params.walletId,
      type: "hold",
      amountKobo: params.chargedKobo,
      referenceType: "order",
    });

    // Create the order (status: pending)
    const [order] = await tx
      .insert(schema.orders)
      .values({
        userId: params.userId,
        status: "pending",
        upstreamCurrency: params.upstreamCurrency,
        upstreamCostMinor: BigInt(params.upstreamCostMinor),
        fxRateMicroNgN: params.fxRateMicroNgN,
        spreadBps: params.spreadBps,
        pricingTier: params.pricingTier,
        pricingRuleId: params.pricingRuleId ?? null,
        flatFeeKobo: params.flatFeeKobo,
        markupBps: params.markupBps,
        landedCostKobo: params.landedCostKobo,
        chargedKobo: params.chargedKobo,
      })
      .returning({ id: schema.orders.id });

    return { orderId: order.id };
  });

  // --- Step 2: Route through the waterfall (pre-dispatch failover) ---
  let result;
  try {
    result = await routeThroughWaterfall(
      { providers, orderId },
      params.buyParams,
    );
  } catch (error) {
    // Pre-dispatch failure: release the hold (refund to wallet)
    await releaseHold(orderId, params.walletId, params.chargedKobo, "provider_error");
    throw error;
  }

  // --- Step 3: Record upstream provider + order id, set dispatchedAt ---
  await db
    .update(schema.orders)
    .set({
      upstreamProvider: result.bought.provider,
      upstreamOrderId: result.bought.orderId,
      phoneNumber: result.bought.phoneNumber,
      dispatchedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(schema.orders.id, orderId));

  return {
    orderId,
    provider: result.bought.provider,
    upstreamOrderId: result.bought.orderId,
    phoneNumber: result.bought.phoneNumber,
    costMinor: result.bought.costMinor,
    hops: result.hops,
  };
}

/**
 * Release a hold and refund to the non-withdrawable wallet.
 * Used on pre-dispatch failure or auto-refund.
 * Exported for the H-1 regression test (real-PG held→available math).
 */
export async function releaseHold(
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

    // Move held → available. Compute in JS and pass via .set() so drizzle
    // sends TYPED bigint params — raw sql`${bigintValue}` interpolates
    // untyped params and PG throws 42725 "operator is not unique". The wallet
    // is row-locked FOR UPDATE above, so this read-modify-write is race-safe.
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
      referenceType: "order",
    });

    // Mark order as released
    await tx
      .update(schema.orders)
      .set({
        status: "released",
        reasonCode,
        updatedAt: new Date(),
      })
      .where(eq(schema.orders.id, orderId));
  });
}
