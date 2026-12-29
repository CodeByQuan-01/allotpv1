import { eq, and } from "drizzle-orm";
import { db } from "./db";
import * as schema from "./schema";
import { divCeil, costGuardOk, landedCostKobo as computeLandedKobo } from "./ledger";

/**
 * Pricing resolver — turns an upstream cost into a full customer pricing
 * snapshot using the live FX rate + active pricing_rules tier (docs §4.5).
 *
 *   effective_fx_micro_ngn = manual_override ?? divCeil(base * (10000 + spread_bps), 10000)
 *   landed_cost_kobo       = divCeil(upstream_cost_micro_usd * effective_fx, 10^10)
 *   raw_retail_kobo        = landed + flat_fee + divCeil(landed * markup_bps, 10000)
 *   retail_kobo            = divCeil(raw_retail, rounding_step) * rounding_step
 *   cost guard:            landed <= divFloor(retail * 83, 100)
 *
 * Pure BigInt — no floats. Throws `price_guard_exceeded` if the guard fails.
 */

export interface ResolvedPricing {
  landedCostKobo: bigint;
  chargedKobo: bigint;
  fxRateMicroNgN: bigint;
  spreadBps: number;
  pricingTier: string;
  pricingRuleId: string;
  flatFeeKobo: bigint;
  markupBps: number;
  upstreamCurrency: string;
}

const FX_ID = "usd_ngn";

/** Effective FX rate (manual override wins, else base × (1 + spread)). */
export async function getEffectiveFx(): Promise<{
  fxRateMicroNgN: bigint;
  spreadBps: number;
}> {
  const [row] = await db
    .select()
    .from(schema.fxRates)
    .where(eq(schema.fxRates.id, FX_ID))
    .limit(1);
  if (!row) {
    throw new Error("FX rate not initialized — seed fx_rates or run the FX worker");
  }
  const base = row.baseRateMicroNgN as bigint;
  const spreadBps = row.spreadBps;
  const override = (row.manualOverrideMicroNgN as bigint | null) ?? null;
  const fxRateMicroNgN =
    override ?? divCeil(base * BigInt(10000 + spreadBps), 10000n);
  return { fxRateMicroNgN, spreadBps };
}

/**
 * Resolve a full pricing snapshot for an upstream cost.
 *
 * @param upstreamCostMicroUsd micro-USD (1e6 scale).
 *   OTP: upstream_cost_cents × 10_000 (1 cent = 10_000 micro-USD).
 *   SMM: orderCostMicroUsd(rate, qty) = divCeil(rate_micro_usd × qty, 1000).
 */
export async function resolvePricing(params: {
  category: "otp" | "rental" | "smm";
  tier: "standard" | "premium";
  upstreamCostMicroUsd: bigint;
  upstreamCurrency?: string;
}): Promise<ResolvedPricing> {
  const { fxRateMicroNgN, spreadBps } = await getEffectiveFx();

  const [rule] = await db
    .select()
    .from(schema.pricingRules)
    .where(
      and(
        eq(schema.pricingRules.category, params.category),
        eq(schema.pricingRules.tier, params.tier),
        eq(schema.pricingRules.isActive, 1),
      ),
    )
    .limit(1);
  if (!rule) {
    throw new Error(
      `No active pricing rule for ${params.category}/${params.tier}`,
    );
  }

  const landed = computeLandedKobo(params.upstreamCostMicroUsd, fxRateMicroNgN);
  const flatFeeKobo = rule.flatFeeKobo as bigint;
  const markupBps = rule.markupBps;
  const roundingStepKobo = rule.roundingStepKobo as bigint;

  const rawRetail =
    landed + flatFeeKobo + divCeil(landed * BigInt(markupBps), 10000n);
  const chargedKobo = divCeil(rawRetail, roundingStepKobo) * roundingStepKobo;

  if (!costGuardOk(landed, chargedKobo)) {
    throw new Error(
      `price_guard_exceeded: landed ${landed} kobo exceeds 83% of charged ${chargedKobo} kobo`,
    );
  }

  return {
    landedCostKobo: landed,
    chargedKobo,
    fxRateMicroNgN,
    spreadBps,
    pricingTier: params.tier,
    pricingRuleId: rule.id,
    flatFeeKobo,
    markupBps,
    upstreamCurrency: params.upstreamCurrency ?? "usd",
  };
}
