import type { SmmPricingSnapshot } from "@/lib/catalog-types";

/**
 * BigInt-safe SMM price preview math.
 *
 * This is an exact mirror of the backend pricing path so the order form can
 * show a live price before POST /api/smm-orders:
 *   - packages/providers/src/smm/types.ts  orderCostMicroUsd(rate, qty)
 *   - packages/db/src/ledger.ts            landedCostKobo / rawRetailKobo /
 *                                          retailKobo / costGuardOk
 *   - packages/db/src/pricing.ts           resolvePricing()
 *
 * Browser-safe: no DB or server imports. Never use floats for money.
 */

const KOBO_SCALE = 10_000_000_000n; // 10^10, 1 kobo (per micro-USD × micro-NGN)

function divCeil(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

/** orderCostMicroUsd(rate, qty) = ceil(rate_micro_usd × qty / 1000). */
export function computeSmmOrderCostMicroUsd(
  rateMicroUsd: bigint,
  quantity: bigint,
): bigint {
  return divCeil(rateMicroUsd * quantity, 1000n);
}

export type SmmPricePreview =
  | { ok: true; chargedKobo: bigint }
  | { ok: false; reason: "price_guard_exceeded" | "invalid" };

/**
 * Compute the customer price in kobo for an SMM order, mirroring the backend
 * resolver including the 83% cost guard.
 */
export function computeSmmPriceKobo(
  rateMicroUsd: bigint,
  quantity: bigint,
  snapshot: SmmPricingSnapshot,
): SmmPricePreview {
  if (quantity <= 0n || rateMicroUsd < 0n) {
    return { ok: false, reason: "invalid" };
  }
  let fx: bigint;
  let flatFee: bigint;
  let step: bigint;
  try {
    fx = BigInt(snapshot.fxRateMicroNgN);
    flatFee = BigInt(snapshot.flatFeeKobo);
    step = BigInt(snapshot.roundingStepKobo);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (fx <= 0n || step <= 0n || flatFee < 0n || snapshot.markupBps < 0) {
    return { ok: false, reason: "invalid" };
  }

  const costMicroUsd = computeSmmOrderCostMicroUsd(rateMicroUsd, quantity);
  const landed = divCeil(costMicroUsd * fx, KOBO_SCALE);
  const rawRetail =
    landed + flatFee + divCeil(landed * BigInt(snapshot.markupBps), 10000n);
  const charged = divCeil(rawRetail, step) * step;

  // 83% cost guard: landed <= floor(charged * 83 / 100).
  if (landed > (charged * 83n) / 100n) {
    return { ok: false, reason: "price_guard_exceeded" };
  }
  return { ok: true, chargedKobo: charged };
}
