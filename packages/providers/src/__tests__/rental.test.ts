import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import {
  SmspoolRentalProvider,
  refundEligibility,
  rentalCostMinor,
  RENTAL_MESSAGES_MIN_INTERVAL_MS,
} from "../otp/rental";
import { ProviderError } from "../otp/types";
import {
  startSmspoolMock,
  withMockUrl,
  type MockServer,
} from "./mock-helper";

// Force mock mode for the rental adapter (same flag as the OTP adapter).
beforeAll(() => {
  process.env.PROVIDER_MODE_SMSPOOL = "mock";
});

// ---------------------------------------------------------------------------
// Pure function: refundEligibility — the spec matrix (fast, no HTTP)
// ---------------------------------------------------------------------------

describe("refundEligibility (pure — spec matrix)", () => {
  const base = {
    isRefundable: 1 as const,
    refundWithinHours: 2,
    refundMinDays: 28,
    days: 28,
    purchasedAt: new Date("2026-12-01T00:00:00Z"),
    smsReceivedCount: 0,
    now: new Date("2026-12-01T01:00:00Z"), // 1h after purchase → within 2h window
  };

  it("happy path: eligible with the user_canceled ledger reason", () => {
    const result = refundEligibility(base);
    expect(result.eligible).toBe(true);
    expect(result.reason).toBe("user_canceled");
  });

  it("non-refundable product (is_refundable = 0) is never eligible", () => {
    const result = refundEligibility({ ...base, isRefundable: 0, refundWithinHours: 0 });
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe("not_refundable");
  });

  it("days below refund_min_days is never refundable (even with zero SMS)", () => {
    const result = refundEligibility({ ...base, days: 7 });
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe("below_refund_min_days");
  });

  it("boundary: days exactly at refund_min_days passes the floor", () => {
    const result = refundEligibility({ ...base, days: 28 }); // === refundMinDays
    expect(result.eligible).toBe(true);
  });

  it("outside the refund_within window is ineligible", () => {
    const result = refundEligibility({
      ...base,
      now: new Date("2026-12-01T03:00:01Z"), // 3h0m1s > 2h window
    });
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe("refund_window_expired");
  });

  it("boundary: exactly at the window edge is eligible", () => {
    const result = refundEligibility({
      ...base,
      now: new Date("2026-12-01T02:00:00Z"), // exactly 2h elapsed
    });
    expect(result.eligible).toBe(true);
    expect(result.reason).toBe("user_canceled");
  });

  it("sms received > 0 blocks the refund", () => {
    const result = refundEligibility({ ...base, smsReceivedCount: 1 });
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe("sms_already_received");
  });

  it("refund_min_days = 0 means no floor (any duration eligible)", () => {
    const result = refundEligibility({ ...base, refundMinDays: 0, days: 1 });
    expect(result.eligible).toBe(true);
  });

  it("is_refundable = 1 with refund_within = 0 is treated as never eligible (documented assumption)", () => {
    const result = refundEligibility({ ...base, refundWithinHours: 0 });
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe("refund_window_expired");
  });

  it("clock skew (now before purchase) is clamped, not broken", () => {
    const result = refundEligibility({
      ...base,
      now: new Date("2026-11-30T00:00:00Z"), // before purchase
    });
    // Elapsed clamped to 0 → still within the window.
    expect(result.eligible).toBe(true);
  });

  it("accepts epoch-millisecond numbers as well as Dates", () => {
    const purchasedAtMs = Date.parse("2026-12-01T00:00:00Z");
    const result = refundEligibility({
      ...base,
      purchasedAt: purchasedAtMs,
      now: purchasedAtMs + 60 * 60 * 1000, // +1h
    });
    expect(result.eligible).toBe(true);
  });
});

describe("rentalCostMinor (pure — integer cents only)", () => {
  it("parses the catalog pricing map to integer cents", () => {
    expect(rentalCostMinor({ "1": "1.50", "7": "7.00", "28": "30.00" }, 7)).toBe(700);
    expect(rentalCostMinor({ "28": "30.00" }, 28)).toBe(3000);
  });

  it("throws PRICE_NOT_FOUND for durations missing from the map", () => {
    try {
      rentalCostMinor({ "1": "1.50" }, 3);
      expect.fail("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(ProviderError);
      expect((e as ProviderError).type).toBe("PRICE_NOT_FOUND");
    }
  });
});

// ---------------------------------------------------------------------------
// Integration: SmspoolRentalProvider vs the in-process SMSPool mock
// ---------------------------------------------------------------------------

describe("SmspoolRentalProvider vs mock — catalog & pricing", () => {
  let mock: MockServer;
  let restoreUrl: () => void;

  beforeAll(async () => {
    mock = await startSmspoolMock();
    restoreUrl = withMockUrl("SMSPOOL_MOCK_URL", mock.url);
  });

  afterAll(async () => {
    restoreUrl();
    await mock.close();
  });

  const provider = new SmspoolRentalProvider();

  it("getRentalCatalog parses refund metadata + pricing (integer cents)", async () => {
    const rows = await provider.getRentalCatalog(1);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.type).toBe(1);
    }

    const multi = rows.find((r) => r.id === "102");
    expect(multi).toBeDefined();
    // Spec example: refund_min_days 28 → 1/3/7/15-day options never refundable
    expect(multi!.isRefundable).toBe(1);
    expect(multi!.refundWithinHours).toBe(2);
    expect(multi!.refundMinDays).toBe(28);
    expect(multi!.pricingMinor["28"]).toBe(3000);
    expect(multi!.pricingUsd["28"]).toBe("30.00");

    const nonRefundable = rows.find((r) => r.id === "103");
    expect(nonRefundable!.isRefundable).toBe(0);
    expect(nonRefundable!.refundWithinHours).toBe(0);
    expect(nonRefundable!.refundMinDays).toBe(0);
  });

  it("getRentalCatalog parses the single_service JSON-string quirk (string vs null)", async () => {
    // type 0: product 101 is single-service → single_service is a JSON string
    const nonExtendable = await provider.getRentalCatalog(0);
    const single = nonExtendable.find((r) => r.id === "101");
    expect(single).toBeDefined();
    expect(single!.singleService).not.toBeNull();
    expect(single!.singleService!.name).toBe("Telegram");
    expect(single!.singleService!.id).toBe("950");
    expect(single!.singleServiceExtend).toBeNull();
    expect(single!.isRefundable).toBe(1);
    expect(single!.refundMinDays).toBe(0);

    // type 1: 102 is multi-service (both null), 103 is single-service extendable (JSON strings)
    const extendable = await provider.getRentalCatalog(1);
    const multi = extendable.find((r) => r.id === "102");
    expect(multi!.singleService).toBeNull();
    expect(multi!.singleServiceExtend).toBeNull();

    const singleExtendable = extendable.find((r) => r.id === "103");
    expect(singleExtendable!.singleService).not.toBeNull();
    expect(singleExtendable!.singleService!.name).toBe("Signal");
    expect(singleExtendable!.singleServiceExtend).not.toBeNull();
    expect(singleExtendable!.singleServiceExtend!.id).toBe("960");
  });

  it("getRentalCatalog rejects invalid types locally", async () => {
    await expect(provider.getRentalCatalog(2 as never)).rejects.toThrow(ProviderError);
  });

  it("getRentalServices returns typed rows (deduped, filterable)", async () => {
    const all = await provider.getRentalServices();
    expect(all.length).toBe(4); // 950, 951, 952, 960 — 950 deduped across products
    expect(all.every((s) => typeof s.id === "string" && s.name.length > 0)).toBe(true);

    const forProduct = await provider.getRentalServices("101");
    expect(forProduct.length).toBe(1);
    expect(forProduct[0].name).toBe("Telegram");

    await expect(provider.getRentalServices("999")).rejects.toThrow(ProviderError);
  });

  it("getRentalPricing returns pricing + extend maps in integer cents", async () => {
    const pricing = await provider.getRentalPricing("102");
    expect(pricing.pricingMinor["1"]).toBe(200);
    expect(pricing.pricingMinor["28"]).toBe(3000);
    expect(pricing.extendMinor["7"]).toBe(700);
    expect(pricing.extendUsd["28"]).toBe("25.00");

    const all = await provider.getRentalPricing();
    expect(Object.keys(all.pricingMinor).length).toBeGreaterThan(0);
  });

  it("getRentalServicePrice: HTTP-200 success:0 error surfaces as a typed ProviderError", async () => {
    // Mock returns HTTP 200 { success: 0, type: "INVALID_PARAMETER" } — the
    // adapter must check the body, never res.ok alone.
    try {
      await provider.getRentalServicePrice("101", 9999);
      expect.fail("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(ProviderError);
      expect((e as ProviderError).type).toBe("INVALID_PARAMETER");
      expect((e as ProviderError).httpStatus).toBe(200); // mixed HTTP 200 failure!
    }

    await expect(provider.getRentalServicePrice("999")).rejects.toThrow(ProviderError);
  });

  it("getRentalServicePrice returns integer cents for valid combos", async () => {
    const price = await provider.getRentalServicePrice("101", 950, 1);
    expect(price.provider).toBe("smspool");
    expect(price.priceUsd).toBe("1.50");
    expect(price.priceMinor).toBe(150);
    expect(Number.isInteger(price.priceMinor)).toBe(true);
  });

  it("getRentalStock returns counts and rejects unknown durations", async () => {
    const before = await provider.getRentalStock("102", 3);
    expect(Number.isInteger(before.count)).toBe(true);
    expect(before.count).toBeGreaterThanOrEqual(0);

    // Unknown duration → mock 422 success:0 PRICE_NOT_FOUND → typed error
    await expect(provider.getRentalStock("101", 3)).rejects.toThrow(ProviderError);

    // Stock decrements when a rental of the same product+duration is bought
    const purchased = await provider.purchaseRental({
      id: "102",
      days: 3,
      serviceId: 950,
      idempotencyKey: `order-${Date.now()}-stock`,
    });
    expect(purchased.rentalCode).toMatch(/^RNT/);
    const after = await provider.getRentalStock("102", 3);
    expect(after.count).toBe(before.count - 1);
  });
});

describe("SmspoolRentalProvider vs mock — purchasing & idempotency", () => {
  let mock: MockServer;
  let restoreUrl: () => void;

  beforeAll(async () => {
    mock = await startSmspoolMock();
    restoreUrl = withMockUrl("SMSPOOL_MOCK_URL", mock.url);
  });

  afterAll(async () => {
    restoreUrl();
    await mock.close();
  });

  beforeEach(async () => {
    await fetch(`${mock.url}/__mock/set_balance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ balance: "50.00" }),
    });
  });

  const provider = new SmspoolRentalProvider();

  it("purchaseRental creates a rental, deducts balance, returns a typed row", async () => {
    const result = await provider.purchaseRental({
      id: "101",
      days: 1,
      idempotencyKey: `order-${Date.now()}-buy`,
    });

    expect(result.provider).toBe("smspool");
    expect(result.rentalCode).toMatch(/^RNT/);
    expect(result.phoneNumber).toMatch(/^\+/);
    expect(result.days).toBe(1);
    expect(result.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(result.costMinor).toBe(150); // $1.50 in integer cents
    expect(Number.isInteger(result.costMinor)).toBe(true);

    const state = await (await fetch(`${mock.url}/__mock/state`)).json();
    expect(state.balance).toBeCloseTo(48.5, 2); // 50.00 - 1.50
  });

  it("purchaseRental: Idempotency-Key replay returns the original rental (no double charge)", async () => {
    const key = `order-idem-${Date.now()}`;
    const first = await provider.purchaseRental({ id: "101", days: 1, idempotencyKey: key });
    const second = await provider.purchaseRental({ id: "101", days: 1, idempotencyKey: key });

    // Same rental — not bought twice
    expect(second.rentalCode).toBe(first.rentalCode);
    expect(second.costMinor).toBe(first.costMinor);

    const state = await (await fetch(`${mock.url}/__mock/state`)).json();
    expect(state.balance).toBeCloseTo(48.5, 2); // deducted only once
  });

  it("purchaseRental: success:0 does NOT consume the idempotency key", async () => {
    const key = `order-nokonsume-${Date.now()}`;
    // Unknown product → 400 success:0 → key must be released for retry
    await expect(
      provider.purchaseRental({ id: "999", days: 1, idempotencyKey: key }),
    ).rejects.toThrow(ProviderError);

    // Same key now works (key was not consumed by the failure)
    const result = await provider.purchaseRental({ id: "101", days: 1, idempotencyKey: key });
    expect(result.rentalCode).toMatch(/^RNT/);
  });

  it("purchaseRental validates locally: missing key / bad days", async () => {
    await expect(
      provider.purchaseRental({ id: "101", days: 1, idempotencyKey: "" }),
    ).rejects.toThrow(ProviderError);
    await expect(
      provider.purchaseRental({ id: "101", days: 0, idempotencyKey: `order-${Date.now()}-z` }),
    ).rejects.toThrow(ProviderError);
  });

  it("mock enforces the Idempotency-Key header on /purchase/rental", async () => {
    const res = await fetch(`${mock.url}/purchase/rental`, {
      method: "POST",
      headers: {
        "Authorization": "Bearer test",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ id: "101", days: "1" }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.type).toBe("MISSING_PARAMETER");
  });

  it("active rentals / history / audit log / info stay in sync", async () => {
    const purchased = await provider.purchaseRental({
      id: "102",
      days: 7,
      serviceId: 950,
      idempotencyKey: `order-${Date.now()}-sync`,
    });

    const active = await provider.getActiveRentals();
    expect(active.some((r) => r.rentalCode === purchased.rentalCode)).toBe(true);

    const history = await provider.getRentalHistory();
    expect(history.some((r) => r.rentalCode === purchased.rentalCode)).toBe(true);

    const audit = await provider.getRentalAuditLog();
    const purchaseEntry = audit.find(
      (e) => e.rentalCode === purchased.rentalCode && e.action === "purchase",
    );
    expect(purchaseEntry).toBeDefined();
    expect(purchaseEntry!.costMinor).toBe(1000); // $10.00 for 7 days of product 102

    const info = await provider.getRentalInfo(purchased.rentalCode);
    expect(info.rentalCode).toBe(purchased.rentalCode);
    expect(info.type).toBe(1);
    expect(info.serviceName).toBe("Telegram");
    expect(info.priceMinor).toBe(1000);
    expect(info.autoExtend).toBe(false);
    expect(info.refundable).toBe(true); // refundable product, no SMS yet
    expect(info.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("refunded rentals drop out of active + history", async () => {
    const purchased = await provider.purchaseRental({
      id: "101",
      days: 1,
      idempotencyKey: `order-${Date.now()}-rh`,
    });
    expect(
      (await provider.getActiveRentals()).some((r) => r.rentalCode === purchased.rentalCode),
    ).toBe(true);

    await provider.refundRental(purchased.rentalCode);

    expect(
      (await provider.getActiveRentals()).some((r) => r.rentalCode === purchased.rentalCode),
    ).toBe(false);
    // retrieve_history = all NON-refunded rentals → refunded ones are excluded
    expect(
      (await provider.getRentalHistory()).some((r) => r.rentalCode === purchased.rentalCode),
    ).toBe(false);
  });

  it("getRentalInfo on an unknown code throws a typed error", async () => {
    await expect(provider.getRentalInfo("RNT999999")).rejects.toThrow(ProviderError);
  });
});

describe("SmspoolRentalProvider vs mock — messages & 3s throttle", () => {
  let mock: MockServer;
  let restoreUrl: () => void;

  beforeAll(async () => {
    mock = await startSmspoolMock();
    restoreUrl = withMockUrl("SMSPOOL_MOCK_URL", mock.url);
  });

  afterAll(async () => {
    restoreUrl();
    await mock.close();
  });

  const provider = new SmspoolRentalProvider();

  it("injects messages via /__mock/emit_rental_sms (rental.sms-shaped payload) and throttles upstream calls", async () => {
    const purchased = await provider.purchaseRental({
      id: "101",
      days: 1,
      idempotencyKey: `order-${Date.now()}-msg`,
    });

    // Inject a message; the mock also returns a rental.sms-shaped webhook
    // payload (full_sms only — no pre-extracted code field).
    const emit = await (
      await fetch(`${mock.url}/__mock/emit_rental_sms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rentalCode: purchased.rentalCode, message: "Your code is 654321" }),
      })
    ).json();
    expect(emit.webhook.event).toBe("rental.sms");
    expect(emit.webhook.full_sms).toBe("Your code is 654321");
    expect(emit.webhook.rental_code).toBe(purchased.rentalCode);
    expect(emit.webhook.phonenumber).toMatch(/^\+/);
    expect(typeof emit.webhook.unix_timestamp).toBe("number");

    // Stub the clock so the throttle window is deterministic.
    const realNow = Date.now;
    let fakeNow = realNow.call(Date);
    const dateSpy = vi.spyOn(Date, "now").mockImplementation(() => fakeNow);
    try {
      // 1st call → upstream fetch
      const first = await provider.getRentalMessages(purchased.rentalCode);
      expect(first.cached).toBe(false);
      expect(first.messages.length).toBe(1);
      expect(first.messages[0].message).toBe("Your code is 654321");
      expect(first.messages[0].receivedAt.getTime()).not.toBe(0);

      // 2nd immediate call → served from the client cache, NO upstream hit
      const fetchesBefore = (await (await fetch(`${mock.url}/__mock/state`)).json())
        .rentalMessageFetches;
      const second = await provider.getRentalMessages(purchased.rentalCode);
      expect(second.cached).toBe(true);
      expect(second.messages).toEqual(first.messages);
      const fetchesAfterSecond = (await (await fetch(`${mock.url}/__mock/state`)).json())
        .rentalMessageFetches;
      expect(fetchesAfterSecond).toBe(fetchesBefore); // client enforced >= 3s

      // Advance past the 3s window → fresh upstream fetch allowed
      fakeNow += RENTAL_MESSAGES_MIN_INTERVAL_MS;
      const third = await provider.getRentalMessages(purchased.rentalCode);
      expect(third.cached).toBe(false);
      const fetchesAfterThird = (await (await fetch(`${mock.url}/__mock/state`)).json())
        .rentalMessageFetches;
      expect(fetchesAfterThird).toBe(fetchesBefore + 1);
    } finally {
      dateSpy.mockRestore();
    }
  });

  it("getRentalMessages on an unknown code throws a typed error", async () => {
    await expect(provider.getRentalMessages("RNT999999")).rejects.toThrow(ProviderError);
  });
});

describe("SmspoolRentalProvider vs mock — refund / extend / reset", () => {
  let mock: MockServer;
  let restoreUrl: () => void;

  beforeAll(async () => {
    mock = await startSmspoolMock();
    restoreUrl = withMockUrl("SMSPOOL_MOCK_URL", mock.url);
  });

  afterAll(async () => {
    restoreUrl();
    await mock.close();
  });

  beforeEach(async () => {
    await fetch(`${mock.url}/__mock/set_balance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ balance: "50.00" }),
    });
  });

  const provider = new SmspoolRentalProvider();

  it("refund flow (eligible): refunds, restores balance, marks refunded", async () => {
    const purchased = await provider.purchaseRental({
      id: "101",
      days: 1,
      idempotencyKey: `order-${Date.now()}-refund`,
    });

    const result = await provider.refundRental(purchased.rentalCode);
    expect(result.provider).toBe("smspool");
    expect(result.refunded).toBe(true);

    const state = await (await fetch(`${mock.url}/__mock/state`)).json();
    expect(state.balance).toBeCloseTo(50.0, 2); // balance moved back
    expect(state.rentals[purchased.rentalCode].refunded).toBe(true);

    // Audit log records the refund
    const audit = await provider.getRentalAuditLog();
    expect(
      audit.some((e) => e.rentalCode === purchased.rentalCode && e.action === "refund"),
    ).toBe(true);

    // A second refund is rejected (HTTP 200 success:0 → typed error)
    await expect(provider.refundRental(purchased.rentalCode)).rejects.toThrow(ProviderError);
  });

  it("refund flow (ineligible): non-refundable product is rejected (HTTP 200 success:0)", async () => {
    const purchased = await provider.purchaseRental({
      id: "103",
      days: 7,
      idempotencyKey: `order-${Date.now()}-nref`,
    });

    try {
      await provider.refundRental(purchased.rentalCode);
      expect.fail("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(ProviderError);
      expect((e as ProviderError).type).toBe("INVALID_PARAMETER");
      expect((e as ProviderError).httpStatus).toBe(200); // mixed HTTP 200 failure
    }

    // Rental is NOT refunded — still active, info says non-refundable
    const info = await provider.getRentalInfo(purchased.rentalCode);
    expect(info.refundable).toBe(false);
    const state = await (await fetch(`${mock.url}/__mock/state`)).json();
    expect(state.rentals[purchased.rentalCode].refunded).toBe(false);
  });

  it("refund flow (ineligible): SMS received blocks the refund", async () => {
    const purchased = await provider.purchaseRental({
      id: "101",
      days: 1,
      idempotencyKey: `order-${Date.now()}-smsblk`,
    });
    await fetch(`${mock.url}/__mock/emit_rental_sms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rentalCode: purchased.rentalCode }),
    });

    await expect(provider.refundRental(purchased.rentalCode)).rejects.toThrow(ProviderError);
    const state = await (await fetch(`${mock.url}/__mock/state`)).json();
    expect(state.rentals[purchased.rentalCode].refunded).toBe(false);
  });

  it("extend flow: adds days and charges extend pricing", async () => {
    const purchased = await provider.purchaseRental({
      id: "102",
      days: 7,
      serviceId: 950,
      idempotencyKey: `order-${Date.now()}-ext`,
    });
    const before = await provider.getRentalInfo(purchased.rentalCode);

    const extended = await provider.extendRental(purchased.rentalCode, 7);
    expect(extended.provider).toBe("smspool");
    // +7 days on the expiry
    expect(extended.expiresAt.getTime()).toBeGreaterThan(before.expiresAt.getTime());

    // Balance: 50.00 - 10.00 (purchase) - 7.00 (extend 7 days of 102) = 33.00
    const state = await (await fetch(`${mock.url}/__mock/state`)).json();
    expect(state.balance).toBeCloseTo(33.0, 2);

    const audit = await provider.getRentalAuditLog();
    expect(
      audit.some((e) => e.rentalCode === purchased.rentalCode && e.action === "extend"),
    ).toBe(true);
  });

  it("extend flow: non-extendable (type 0) rentals are rejected", async () => {
    const purchased = await provider.purchaseRental({
      id: "101",
      days: 1,
      idempotencyKey: `order-${Date.now()}-extno`,
    });
    await expect(provider.extendRental(purchased.rentalCode, 1)).rejects.toThrow(ProviderError);
  });

  it("resetRentalPort succeeds for resettable rentals", async () => {
    const purchased = await provider.purchaseRental({
      id: "101",
      days: 1,
      idempotencyKey: `order-${Date.now()}-rst`,
    });
    const result = await provider.resetRentalPort(purchased.rentalCode);
    expect(result.provider).toBe("smspool");
    expect(result.rentalCode).toBe(purchased.rentalCode);
  });

  it("resetRentalPort: 400 for non-resettable types surfaces as a typed error", async () => {
    const purchased = await provider.purchaseRental({
      id: "103",
      days: 7,
      idempotencyKey: `order-${Date.now()}-rstno`,
    });
    try {
      await provider.resetRentalPort(purchased.rentalCode);
      expect.fail("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(ProviderError);
      expect((e as ProviderError).type).toBe("INVALID_PARAMETER");
      expect((e as ProviderError).httpStatus).toBe(400);
    }
  });
});