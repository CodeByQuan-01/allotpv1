import { describe, it, expect, beforeAll } from "vitest";
import { pool } from "./setup";
import { resolvePricing, getEffectiveFx } from "../pricing";

/**
 * Pricing resolver tests (docs §4.5).
 *
 * Self-contained: seeds its own fx_rates + pricing_rules so it does not depend
 * on migration state or on other test files (the ledger tests TRUNCATE
 * pricing_rules). Runs against the dedicated test DB (vitest env pins
 * DATABASE_URL to allotp_test — never the shared dev DB).
 */
beforeAll(async () => {
  // Known FX: ₦1,400/$ base + 12% spread → ₦1,568/$ effective.
  await pool.query(`
    INSERT INTO fx_rates (id, base_rate_micro_ngn, spread_bps, source, fetched_at)
    VALUES ('usd_ngn', 1400000000, 1200, 'test', NOW())
    ON CONFLICT (id) DO UPDATE SET base_rate_micro_ngn = 1400000000, spread_bps = 1200
  `);
  // Known pricing rules (docs §4.5 defaults) for the tiers under test.
  await pool.query(`
    INSERT INTO pricing_rules (id, category, tier, flat_fee_kobo, markup_bps, rounding_step_kobo, is_active, updated_at) VALUES
      ('otp-standard', 'otp', 'standard', 40000, 5000, 5000, 1, NOW()),
      ('otp-premium', 'otp', 'premium', 70000, 6000, 10000, 1, NOW()),
      ('smm-standard', 'smm', 'standard', 10000, 4000, 1000, 1, NOW())
    ON CONFLICT (id) DO UPDATE SET
      flat_fee_kobo = EXCLUDED.flat_fee_kobo,
      markup_bps = EXCLUDED.markup_bps,
      rounding_step_kobo = EXCLUDED.rounding_step_kobo,
      is_active = 1
  `);
});

describe("resolvePricing", () => {
  it("computes effective FX = base × (1 + spread)", async () => {
    const { fxRateMicroNgN, spreadBps } = await getEffectiveFx();
    // ₦1,400/$ × 1.12 = ₦1,568/$ = 1_568_000_000 micro-ngn
    expect(fxRateMicroNgN).toBe(1_568_000_000n);
    expect(spreadBps).toBe(1200);
  });

  it("reproduces the documented example: $0.20 OTP standard → ₦900", async () => {
    const pricing = await resolvePricing({
      category: "otp",
      tier: "standard",
      upstreamCostMicroUsd: 200_000n, // $0.20 = 20 cents = 200_000 micro-USD
    });
    // landed = ceil(200_000 × 1_568_000_000 / 10^10) = 31_360 kobo
    expect(pricing.landedCostKobo).toBe(31_360n);
    // raw = 31_360 + 40_000 (flat) + ceil(31_360 × 5000 / 10000) = 87_040
    // charged = ceil(87_040 / 5_000) × 5_000 = 90_000 kobo = ₦900
    expect(pricing.chargedKobo).toBe(90_000n);
  });

  it("holds the 83% cost guard", async () => {
    const pricing = await resolvePricing({
      category: "otp",
      tier: "premium",
      upstreamCostMicroUsd: 1_000_000n, // $1.00
    });
    const guard = (pricing.chargedKobo * 83n) / 100n;
    expect(pricing.landedCostKobo).toBeLessThanOrEqual(guard);
  });

  it("charges more for premium than standard on the same cost", async () => {
    const std = await resolvePricing({
      category: "otp",
      tier: "standard",
      upstreamCostMicroUsd: 500_000n,
    });
    const prem = await resolvePricing({
      category: "otp",
      tier: "premium",
      upstreamCostMicroUsd: 500_000n,
    });
    expect(prem.chargedKobo).toBeGreaterThan(std.chargedKobo);
  });

  it("rounds charged up to the tier's rounding step", async () => {
    const std = await resolvePricing({
      category: "otp",
      tier: "standard",
      upstreamCostMicroUsd: 200_000n,
    });
    expect(std.chargedKobo % 5000n).toBe(0n); // standard step = ₦50
  });

  it("throws when no active pricing rule exists for the category/tier", async () => {
    // Deactivate rental/premium (no other test uses rental) so the "missing
    // rule" path is deterministic regardless of migration/truncation state.
    await pool.query(
      `UPDATE pricing_rules SET is_active = 0 WHERE category = 'rental' AND tier = 'premium'`,
    );
    await expect(
      resolvePricing({
        category: "rental",
        tier: "premium",
        upstreamCostMicroUsd: 1_000_000n,
      }),
    ).rejects.toThrow(/No active pricing rule/i);
  });
});
