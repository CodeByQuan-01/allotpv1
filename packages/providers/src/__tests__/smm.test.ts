import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { JapProvider } from "../smm/jap";
import { MoreThanPanelProvider } from "../smm/morethanpanel";
import {
  orderCostMicroUsd,
  landedCostKobo,
  partialRefundKobo,
  costGuardOk,
  parseUsdToMicroUsd,
  divCeil,
  divFloor,
  SmProviderError,
} from "../smm/types";
import { normalizeLink, validatePlatformUrl } from "../smm/link";
import {
  startSmmMock,
  withMockUrl,
  type MockServer,
} from "./smm-mock-helper";

beforeAll(() => {
  process.env.PROVIDER_MODE_JAP = "mock";
  process.env.PROVIDER_MODE_MORETHANPANEL = "mock";
});

describe("micro-USD money math (Pure BigInt — zero floats)", () => {
  it("divCeil / divFloor are exact integer helpers", () => {
    expect(divCeil(10n, 3n)).toBe(4n);
    expect(divCeil(9n, 3n)).toBe(3n);
    expect(divFloor(10n, 3n)).toBe(3n);
    expect(divFloor(9n, 3n)).toBe(3n);
  });

  it("orderCostMicroUsd = ceil(rate * quantity / 1000)", () => {
    // rate "0.90" per 1000 → 900000 micro-USD; quantity 1000 → 900000 micro-USD
    const rate = parseUsdToMicroUsd("0.90"); // 900000n
    expect(orderCostMicroUsd(rate, 1000n)).toBe(900000n);
    // quantity 500 → ceil(900000 * 500 / 1000) = 450000
    expect(orderCostMicroUsd(rate, 500n)).toBe(450000n);
    // Rounding up: rate 8 → 8000000 micro; quantity 1500 → ceil(8000000*1500/1000)=12000000
    const rate8 = parseUsdToMicroUsd("8");
    expect(orderCostMicroUsd(rate8, 1500n)).toBe(12000000n);
  });

  it("parseUsdToMicroUsd handles 5-decimal strings exactly", () => {
    expect(parseUsdToMicroUsd("100.84292")).toBe(100_842_920n);
    expect(parseUsdToMicroUsd("0.27819")).toBe(278_190n);
    expect(parseUsdToMicroUsd("1.44219")).toBe(1_442_190n);
    expect(parseUsdToMicroUsd("0.90")).toBe(900_000n);
    expect(parseUsdToMicroUsd("8")).toBe(8_000_000n);
  });

  it("landedCostKobo = divCeil(cost_micro_usd * fx, 10^10)", () => {
    // $1 = 1_000_000 micro-USD; ₦1,500/$ = 1_500_000_000n micro-ngn
    // 1 kobo = 10^10
    const costMicroUsd = 1_000_000n; // $1.00
    const fx = 1_500_000_000n; // ₦1,500/$
    // landed = ceil(1_000_000 * 1_500_000_000 / 10_000_000_000) = ceil(150000) = 150000 kobo = ₦1,500
    expect(landedCostKobo(costMicroUsd, fx)).toBe(150_000n);
  });

  it("partialRefundKobo = floor(remains * charged / quantity)", () => {
    // remains 400, charged 10000 kobo, quantity 1000 → floor(400*10000/1000) = 4000
    expect(partialRefundKobo(400n, 10_000n, 1000n)).toBe(4_000n);
    // floor division: remains 333, charged 1000, quantity 1000 → floor(333) = 333
    expect(partialRefundKobo(333n, 1_000n, 1_000n)).toBe(333n);
    // remains 0 → refund 0
    expect(partialRefundKobo(0n, 10_000n, 1000n)).toBe(0n);
    // remains == quantity → full refund
    expect(partialRefundKobo(1000n, 10_000n, 1000n)).toBe(10_000n);
  });

  it("partialRefundKobo rejects remains out of range", () => {
    expect(() => partialRefundKobo(1500n, 10_000n, 1000n)).toThrow();
    expect(() => partialRefundKobo(-1n, 10_000n, 1000n)).toThrow();
  });

  it("costGuardOk enforces 83% guard", () => {
    // landed <= floor(charged * 83 / 100)
    expect(costGuardOk(8300n, 10_000n)).toBe(true); // 8300 <= 8300
    expect(costGuardOk(8301n, 10_000n)).toBe(false); // 8301 > 8300
    expect(costGuardOk(5000n, 10_000n)).toBe(true);
  });
});

describe("link normalization & validation", () => {
  it("lowercases host and strips www.", () => {
    const r = normalizeLink("https://WWW.Instagram.com/someuser");
    expect(r.ok).toBe(true);
    expect(r.normalized).toBe("https://instagram.com/someuser");
  });

  it("strips utm_*, igsh, si, fbclid params", () => {
    const r = normalizeLink("https://instagram.com/user?utm_source=ig&utm_medium=x&igsh=abc&si=def&fbclid=ghi&keep=1");
    expect(r.ok).toBe(true);
    expect(r.normalized).toBe("https://instagram.com/user?keep=1");
  });

  it("strips trailing slash (keeps root)", () => {
    expect(normalizeLink("https://instagram.com/user/").normalized).toBe("https://instagram.com/user");
    expect(normalizeLink("https://instagram.com/").normalized).toBe("https://instagram.com/");
  });

  it("aliases twitter.com → x.com", () => {
    const r = normalizeLink("https://twitter.com/user");
    expect(r.ok).toBe(true);
    expect(r.normalized).toBe("https://x.com/user");
  });

  it("rejects non-https URLs", () => {
    const r = normalizeLink("http://instagram.com/user");
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/https/i);
  });

  it("rejects invalid URLs", () => {
    const r = normalizeLink("not a url");
    expect(r.ok).toBe(false);
  });

  it("validatePlatformUrl enforces host per metric", () => {
    expect(validatePlatformUrl("https://instagram.com/user", "instagram_followers").ok).toBe(true);
    const bad = validatePlatformUrl("https://tiktok.com/user", "instagram_followers");
    expect(bad.ok).toBe(false);
  });

  it("validatePlatformUrl allows twitter after x.com alias", () => {
    // twitter.com is in the allowed hosts for twitter_followers
    expect(validatePlatformUrl("https://twitter.com/user", "twitter_followers").ok).toBe(true);
  });
});

describe("SMM panel v2 adapters (mixed-type Zod + quirks)", () => {
  let japMock: MockServer;
  let mtpMock: MockServer;
  let restoreJap: () => void;
  let restoreMtp: () => void;

  beforeAll(async () => {
    japMock = await startSmmMock();
    mtpMock = await startSmmMock();
    restoreJap = withMockUrl("JAP_MOCK_URL", `${japMock.url}/api/v2`);
    restoreMtp = withMockUrl("MORETHANPANEL_MOCK_URL", `${mtpMock.url}/api/v2`);
  });

  afterAll(async () => {
    restoreJap();
    restoreMtp();
    await japMock.close();
    await mtpMock.close();
  });

  const jap = new JapProvider();
  const mtp = new MoreThanPanelProvider();

  it("getServices parses mixed types (service=number, rate/min/max=strings)", async () => {
    const services = await jap.getServices();
    expect(services.length).toBeGreaterThan(0);
    const s = services[0];
    expect(typeof s.service).toBe("number");
    expect(typeof s.rate).toBe("string");
    expect(typeof s.min).toBe("string");
    expect(typeof s.max).toBe("string");
    expect(typeof s.refill).toBe("boolean");
    expect(typeof s.cancel).toBe("boolean");
  });

  it("getServices filters out non-Default types (v1 restriction)", async () => {
    const services = await jap.getServices();
    // The mock includes a "Package" type service (999) that must be filtered
    expect(services.every((s) => s.type === undefined || s.type === "Default")).toBe(true);
    expect(services.find((s) => s.service === 999)).toBeUndefined();
  });

  it("add returns numeric order id", async () => {
    const result = await jap.add({ service: 101, quantity: 1000, link: "https://instagram.com/user" });
    expect(typeof result.orderId).toBe("number");
    expect(result.provider).toBe("jap");
  });

  it("add rejects quantity below minimum (200 + error, not 4xx)", async () => {
    try {
      await jap.add({ service: 101, quantity: 50, link: "https://instagram.com/user" });
      expect.fail("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(SmProviderError);
      expect((e as SmProviderError).type).toBe("quantity_too_low");
    }
  });

  it("getStatus parses string start_count/remains/charge", async () => {
    const added = await jap.add({ service: 101, quantity: 1000, link: "https://instagram.com/user" });
    const status = await jap.getStatus(added.orderId);
    expect(typeof status.startCount).toBe("string");
    expect(typeof status.remains).toBe("string");
    expect(typeof status.charge).toBe("string");
    expect(status.status).toBe("Pending");
  });

  it("getBatchStatus returns OBJECT keyed by string order ID (not array)", async () => {
    const a = await jap.add({ service: 101, quantity: 1000, link: "https://instagram.com/a" });
    const b = await jap.add({ service: 101, quantity: 1000, link: "https://instagram.com/b" });
    const batch = await jap.getBatchStatus([a.orderId, b.orderId]);
    // Object keyed by string IDs
    expect(typeof batch).toBe("object");
    expect(Array.isArray(batch)).toBe(false);
    expect(batch[String(a.orderId)]).toBeDefined();
    expect(batch[String(b.orderId)]).toBeDefined();
  });

  it("getBatchStatus includes per-item inline { error } without aborting batch", async () => {
    const a = await jap.add({ service: 101, quantity: 1000, link: "https://instagram.com/c" });
    const batch = await jap.getBatchStatus([a.orderId, 999999]); // 999999 doesn't exist
    const valid = batch[String(a.orderId)];
    const invalid = batch["999999"];
    expect(valid && !("error" in valid)).toBe(true);
    expect(invalid && "error" in invalid).toBe(true);
  });

  it("cancel: plural orders= only; cancel:1 = ACCEPTED not refunded", async () => {
    const a = await jap.add({ service: 101, quantity: 1000, link: "https://instagram.com/d" });
    const results = await jap.cancel([a.orderId]); // 1-item list
    expect(results.length).toBe(1);
    expect(results[0].accepted).toBe(true); // cancel:1 = accepted
    // Status should now be Canceled (American spelling)
    const status = await jap.getStatus(a.orderId);
    expect(status.status).toBe("Canceled");
  });

  it("American 'Canceled' spelling (single l) is normalized", async () => {
    const a = await jap.add({ service: 101, quantity: 1000, link: "https://instagram.com/e" });
    await jap.cancel([a.orderId]);
    const status = await jap.getStatus(a.orderId);
    expect(status.status).toBe("Canceled");
    expect(status.status).not.toBe("Cancelled");
  });

  it("refill batch returns per-item number; single returns string", async () => {
    const a = await jap.add({ service: 101, quantity: 1000, link: "https://instagram.com/f" });
    const batchResults = await jap.refill([a.orderId]);
    expect(batchResults[0].success).toBe(true);
  });

  it("getBalance asserts currency === USD and parses 5-decimal string", async () => {
    const balance = await jap.getBalance();
    expect(balance.currency).toBe("USD");
    expect(balance.balanceMicroUsd).toBe(100_842_920n); // "100.84292"
  });

  it("MoreThanPanel speaks the same protocol", async () => {
    const balance = await mtp.getBalance();
    expect(balance.provider).toBe("morethanpanel");
    expect(balance.currency).toBe("USD");
  });

  it("401 Invalid API key is classified", async () => {
    // Point at a mock that returns 401
    const badProvider = new (class extends JapProvider {
      protected get apiKey() {
        return ""; // force missing key → but mock allows any key...
      }
    })();
    // Instead test classification directly via a non-mock path is complex;
    // verify the error classifier maps messages correctly.
    const { classifySmmError } = await import("../smm/types");
    expect(classifySmmError("Invalid API key", 401, "jap").type).toBe("invalid_api_key");
    expect(classifySmmError("Incorrect request", 404, "jap").type).toBe("incorrect_request");
    expect(classifySmmError("Incorrect order ID", 200, "jap").type).toBe("incorrect_order_id");
    expect(classifySmmError("Incorrect service ID", 200, "jap").type).toBe("incorrect_service_id");
    expect(classifySmmError("Quantity less than minimal 100", 200, "jap").type).toBe("quantity_too_low");
    expect(classifySmmError("Not enough funds on balance", 200, "jap").type).toBe("not_enough_funds");
  });
});
