import { describe, it, expect } from "vitest";
import {
  landedCostKobo,
  rawRetailKobo,
  retailKobo,
  costGuardOk,
} from "@allotp/db";
import { rentalTierFor, CENT_TO_MICRO_USD, serializeRental } from "../_shared";

/**
 * Phase 4b rental pricing — pure snapshot math + anonymization contract.
 *
 * Mirrors the SEEDED rental pricing rules (packages/db test setup):
 *   standard: flat 50000 kobo (₦500), markup 3500 bps (+35%), step 10000 (₦100)
 *   premium:  flat 100000 kobo (₦1,000), markup 4500 bps (+45%), step 10000
 * with a fixed FX of ₦1,568/USD (1_568_000_000 micro-NGN) — the docs/06
 * worked examples ($2.00 → ₦4,800 standard; $5.00 → ₦11,100 standard /
 * ₦12,400 premium) must reproduce EXACTLY (integer kobo, no floats).
 */

const FX_MICRO_NGN = 1_568_000_000n; // ₦1,568 / USD
const RULES = {
  standard: { flatFeeKobo: 50_000n, markupBps: 3_500, stepKobo: 10_000n },
  premium: { flatFeeKobo: 100_000n, markupBps: 4_500, stepKobo: 10_000n },
} as const;

type Tier = keyof typeof RULES;

/** Replicate resolvePricing()'s pure math for a given tier. */
function priceKobo(costMinorUsdCents: number, tier: Tier): bigint {
  const rule = RULES[tier];
  const costMicroUsd = BigInt(costMinorUsdCents) * CENT_TO_MICRO_USD;
  const landed = landedCostKobo(costMicroUsd, FX_MICRO_NGN);
  const raw = rawRetailKobo(landed, rule.flatFeeKobo, BigInt(rule.markupBps));
  const charged = retailKobo(raw, rule.stepKobo);
  expect(costGuardOk(landed, charged)).toBe(true); // 83% guard must hold
  return charged;
}

// ---------------------------------------------------------------------------
// Tier selection (docs/06 §rental rules)
// ---------------------------------------------------------------------------

describe("rentalTierFor", () => {
  it("non-extendable short durations price as standard", () => {
    expect(rentalTierFor(0, 1)).toBe("standard");
    expect(rentalTierFor(0, 3)).toBe("standard");
  });

  it("long durations (>= 7 days) price as premium even when non-extendable", () => {
    expect(rentalTierFor(0, 7)).toBe("premium");
    expect(rentalTierFor(0, 30)).toBe("premium");
  });

  it("extendable products (type 1) always price as premium", () => {
    expect(rentalTierFor(1, 1)).toBe("premium");
    expect(rentalTierFor(1, 28)).toBe("premium");
  });
});

// ---------------------------------------------------------------------------
// Micro-USD conversion + docs/06 worked examples
// ---------------------------------------------------------------------------

describe("rental pricing snapshot math (integer kobo only)", () => {
  it("converts integer USD cents to micro-USD without floats", () => {
    expect(200n * CENT_TO_MICRO_USD).toBe(2_000_000n); // $2.00
    expect(1n * CENT_TO_MICRO_USD).toBe(10_000n); // $0.01
  });

  it("$2.00 standard → ₦4,800 (docs/06 example)", () => {
    expect(priceKobo(200, "standard")).toBe(480_000n);
  });

  it("$5.00 standard → ₦11,100 (docs/06 example)", () => {
    expect(priceKobo(500, "standard")).toBe(1_110_000n);
  });

  it("$5.00 premium → ₦12,400 (docs/06 example)", () => {
    expect(priceKobo(500, "premium")).toBe(1_240_000n);
  });

  it("prices are monotonically increasing in cost and rounded up to ₦100", () => {
    const a = priceKobo(150, "standard"); // $1.50
    const b = priceKobo(700, "standard"); // $7.00
    expect(b).toBeGreaterThan(a);
    expect(a % 10_000n).toBe(0n);
    expect(b % 10_000n).toBe(0n);
  });
});

// ---------------------------------------------------------------------------
// Anonymization contract (docs §1)
// ---------------------------------------------------------------------------

describe("serializeRental (customer-facing shape)", () => {
  const fakeRow = {
    id: "11111111-2222-3333-4444-555555555555",
    userId: "user-1",
    status: "active",
    upstreamProvider: "smspool",
    productId: "101",
    productType: 0,
    serviceId: "950",
    serviceName: "Telegram",
    upstreamOrderId: "RNT7000", // rental_code — must NEVER leak
    phoneNumber: "+234800670000",
    days: 7,
    extendedDays: 0,
    upstreamCurrency: "usd",
    upstreamCostMinor: 700n, // upstream cents — must NEVER leak
    fxRateMicroNgN: FX_MICRO_NGN,
    spreadBps: 1200,
    pricingTier: "premium",
    pricingRuleId: "rental-premium",
    flatFeeKobo: 100_000n,
    markupBps: 4_500,
    landedCostKobo: 1_097_600n, // landed cost — must NEVER leak
    chargedKobo: 1_750_000n,
    extensionChargedKobo: 0n,
    pendingExtensionDays: 0,
    pendingExtensionKobo: 0n,
    isRefundable: 1,
    refundWithinHours: 2,
    refundMinDays: 0,
    expiresAt: new Date("2027-01-06T00:00:00Z"),
    reminderSent48h: false,
    reminderSent24h: false,
    idempotencyKey: "secret-key",
    refundedKobo: null,
    reasonCode: null,
    needsReconcile: false,
    createdAt: new Date("2026-12-30T00:00:00Z"),
    updatedAt: new Date("2026-12-30T00:00:00Z"),
  } as const;

  it("exposes only customer-facing fields as kobo strings", () => {
    const out = serializeRental(fakeRow as any);
    expect(out.id).toBe(fakeRow.id);
    expect(out.status).toBe("active");
    expect(out.serviceName).toBe("Telegram");
    expect(out.chargedKobo).toBe("1750000");
    expect(out.purchaseChargedKobo).toBe("1750000");
    expect(out.extensionChargedKobo).toBe("0");
    expect(out.refundedKobo).toBeNull();
    expect(out.expiresAt).toBe("2027-01-06T00:00:00.000Z");
  });

  it("NEVER leaks provider, rental code, upstream cost, landed cost, or keys", () => {
    const out = serializeRental(fakeRow as any);
    const serialized = JSON.stringify(out);
    expect(serialized).not.toContain("smspool");
    expect(serialized).not.toContain("RNT7000");
    expect(serialized).not.toContain("1097600"); // landed cost
    expect(serialized).not.toContain("rental-premium"); // rule id
    expect(serialized).not.toContain("secret-key");
    expect(out).not.toHaveProperty("upstreamProvider");
    expect(out).not.toHaveProperty("upstreamOrderId");
    expect(out).not.toHaveProperty("landedCostKobo");
    expect(out).not.toHaveProperty("idempotencyKey");
  });
});