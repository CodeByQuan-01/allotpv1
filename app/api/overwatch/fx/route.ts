import { NextRequest, NextResponse } from "next/server";
import { db, schema } from "@allotp/db";
import { eq } from "drizzle-orm";
import { requireOverwatch } from "@/lib/overwatch";
import { divCeil, divFloor } from "@allotp/providers";

/**
 * GET/PATCH /api/overwatch/fx — FX & Repricing (Phase 6).
 *
 * FX pipeline state + effective rate + pricing tier controls + a live preview
 * calculator for $0.20 / $0.50 / $1.00 / $5.00 (docs §4.5).
 *
 *   effective_fx_micro_ngn = manual_override_micro_ngn
 *     ?? divCeil(base_rate_micro_ngn * (10000 + spread_bps), 10000)
 *
 *   landed_cost_kobo = divCeil(cost_micro_usd * effective_fx_micro_ngn, 10^10)
 *   raw_retail_kobo  = landed + flat_fee + divCeil(landed * markup_bps, 10000)
 *   retail_kobo      = divCeil(raw_retail, rounding_step) * rounding_step
 *   cost guard:      landed <= divFloor(retail * 83, 100)
 *
 * GET  → current FX + tiers + preview calculator
 * PATCH → update spread_bps / manual_override_micro_ngn / base_rate_micro_ngn
 */

const FX_ROW_ID = "usd_ngn";
const MICRO_NGN_PER_NAIRA = 1_000_000n; // ₦1 = 10^6 micro-ngn
const KOBO_SCALE = 10_000_000_000n; // 1 kobo = 10^10

/** P2-6: BigInt("abc")/BigInt("1.5") throw uncaught SyntaxError → 500.
 *  P2-4: 15-digit cap — unbounded digit strings overflow int8 (22003). */
const NON_NEG_INT = /^(0|[1-9][0-9]{0,14})$/;

/** Compute effective FX from base + spread, or manual override. */
function effectiveFx(
  baseRateMicroNgN: bigint,
  spreadBps: number,
  manualOverrideMicroNgN: bigint | null,
): bigint {
  if (manualOverrideMicroNgN !== null && manualOverrideMicroNgN !== undefined) {
    return manualOverrideMicroNgN;
  }
  return divCeil(baseRateMicroNgN * BigInt(10000 + spreadBps), 10000n);
}

/** Preview calculator: retail kobo for a USD cost under a pricing tier. */
function previewForUsd(
  usd: number,
  effectiveFxMicroNgN: bigint,
  tier: { flatFeeKobo: bigint; markupBps: number; roundingStepKobo: bigint },
) {
  const costMicroUsd = BigInt(Math.round(usd * 1_000_000)); // $1 = 10^6 micro-USD
  const landed = divCeil(costMicroUsd * effectiveFxMicroNgN, KOBO_SCALE);
  const rawRetail =
    landed + tier.flatFeeKobo + divCeil(landed * BigInt(tier.markupBps), 10000n);
  const retail = divCeil(rawRetail, tier.roundingStepKobo) * tier.roundingStepKobo;
  const costGuardOk = landed <= divFloor(retail * 83n, 100n);
  return {
    usd,
    landedCostKobo: landed.toString(),
    retailKobo: retail.toString(),
    grossMarginPct: retail > 0n ? Number((divFloor((retail - landed) * 10000n, retail) )) / 100 : 0,
    costGuardOk,
  };
}

async function getFxRow() {
  const [row] = await db
    .select()
    .from(schema.fxRates)
    .where(eq(schema.fxRates.id, FX_ROW_ID))
    .limit(1);
  return row ?? null;
}

export async function GET(req: NextRequest) {
  const guard = await requireOverwatch(req);
  if (!guard.ok) return guard.response;

  let fx = await getFxRow();

  // Lazy-seed a sensible default if the FX worker hasn't run yet.
  if (!fx) {
    await db.insert(schema.fxRates).values({
      id: FX_ROW_ID,
      baseRateMicroNgN: 1_400_000_000n, // ₦1,400/$ official (late Dec 2026)
      spreadBps: 1200, // +12%
      source: "manual_seed",
      fetchedAt: new Date(),
    });
    fx = await getFxRow();
  }

  const effFx = effectiveFx(
    fx.baseRateMicroNgN as bigint,
    fx.spreadBps,
    (fx.manualOverrideMicroNgN as bigint | null) ?? null,
  );

  // Pricing tiers for the preview calculator (OTP standard is the headline)
  const tiers = await db.select().from(schema.pricingRules);
  const otpStandard = tiers.find((t) => t.category === "otp" && t.tier === "standard");

  const preview =
    otpStandard !== undefined
      ? [0.2, 0.5, 1.0, 5.0].map((usd) =>
          previewForUsd(usd, effFx, {
            flatFeeKobo: otpStandard.flatFeeKobo as bigint,
            markupBps: otpStandard.markupBps,
            roundingStepKobo: otpStandard.roundingStepKobo as bigint,
          }),
        )
      : [];

  return NextResponse.json({
    fx: {
      baseRateMicroNgN: (fx.baseRateMicroNgN as bigint).toString(),
      baseRateNgnPerUsd: Number(fx.baseRateMicroNgN as bigint) / Number(MICRO_NGN_PER_NAIRA),
      spreadBps: fx.spreadBps,
      spreadPct: fx.spreadBps / 100,
      manualOverrideMicroNgN:
        (fx.manualOverrideMicroNgN as bigint | null)?.toString() ?? null,
      effectiveFxMicroNgN: effFx.toString(),
      effectiveNgnPerUsd: Number(effFx) / Number(MICRO_NGN_PER_NAIRA),
      source: fx.source,
      fetchedAt: fx.fetchedAt?.toISOString() ?? null,
      staleBeyond24h: fx.fetchedAt
        ? Date.now() - fx.fetchedAt.getTime() > 24 * 60 * 60 * 1000
        : true,
    },
    pricingTiers: tiers.map((t) => ({
      id: t.id,
      category: t.category,
      tier: t.tier,
      flatFeeKobo: (t.flatFeeKobo as bigint).toString(),
      markupBps: t.markupBps,
      roundingStepKobo: (t.roundingStepKobo as bigint).toString(),
      fixedOverrideKobo: (t.fixedOverrideKobo as bigint | null)?.toString() ?? null,
      isActive: t.isActive === 1,
    })),
    previewCalculator: preview,
  });
}

export async function PATCH(req: NextRequest) {
  const guard = await requireOverwatch(req);
  if (!guard.ok) return guard.response;

  let body: {
    spread_bps?: number;
    manual_override_micro_ngn?: string | null;
    base_rate_micro_ngn?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const fx = await getFxRow();
  if (!fx) {
    return NextResponse.json({ error: "FX row not initialized" }, { status: 500 });
  }

  const updates: Partial<typeof fx> = { updatedAt: new Date() };

  if (body.spread_bps !== undefined) {
    if (!Number.isInteger(body.spread_bps) || body.spread_bps < 0 || body.spread_bps > 10000) {
      return NextResponse.json(
        { error: "spread_bps must be an integer 0–10000" },
        { status: 400 },
      );
    }
    updates.spreadBps = body.spread_bps;
  }

  if (body.manual_override_micro_ngn !== undefined) {
    if (
      body.manual_override_micro_ngn !== null &&
      (typeof body.manual_override_micro_ngn !== "string" ||
        !NON_NEG_INT.test(body.manual_override_micro_ngn))
    ) {
      return NextResponse.json(
        {
          error:
            "manual_override_micro_ngn must be a non-negative integer string or null",
        },
        { status: 400 },
      );
    }
    updates.manualOverrideMicroNgN =
      body.manual_override_micro_ngn === null
        ? null
        : BigInt(body.manual_override_micro_ngn);
    if (body.manual_override_micro_ngn !== null) updates.source = "manual";
  }

  if (body.base_rate_micro_ngn !== undefined) {
    if (
      typeof body.base_rate_micro_ngn !== "string" ||
      !NON_NEG_INT.test(body.base_rate_micro_ngn)
    ) {
      return NextResponse.json(
        { error: "base_rate_micro_ngn must be a non-negative integer string" },
        { status: 400 },
      );
    }
    updates.baseRateMicroNgN = BigInt(body.base_rate_micro_ngn);
  }

  await db.update(schema.fxRates).set(updates).where(eq(schema.fxRates.id, FX_ROW_ID));

  // Return the updated effective rate
  const updated = await getFxRow();
  const effFx = effectiveFx(
    updated!.baseRateMicroNgN as bigint,
    updated!.spreadBps,
    (updated!.manualOverrideMicroNgN as bigint | null) ?? null,
  );

  return NextResponse.json({
    ok: true,
    effectiveFxMicroNgN: effFx.toString(),
    effectiveNgnPerUsd: Number(effFx) / Number(MICRO_NGN_PER_NAIRA),
  });
}
