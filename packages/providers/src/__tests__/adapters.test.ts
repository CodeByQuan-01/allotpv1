import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { HeroSmsProvider } from "../otp/herosms";
import { TigerSmsProvider } from "../otp/tigersms";
import { SmsPoolProvider } from "../otp/smspool";
import { ProviderError } from "../otp/types";
import {
  startHerosmsMock,
  startTigersmsMock,
  startSmspoolMock,
  withMockUrl,
  type MockServer,
} from "./mock-helper";

// Force mock mode for all adapters
beforeAll(() => {
  process.env.PROVIDER_MODE_HEROSMS = "mock";
  process.env.PROVIDER_MODE_TIGERSMS = "mock";
  process.env.PROVIDER_MODE_SMSPOOL = "mock";
});

describe("HeroSMS adapter (OTP-A)", () => {
  let mock: MockServer;
  let restoreUrl: () => void;

  beforeAll(async () => {
    mock = await startHerosmsMock();
    restoreUrl = withMockUrl("HEROSMS_MOCK_URL", `${mock.url}/stubs/handler_api.php`);
  });

  afterAll(async () => {
    restoreUrl();
    await mock.close();
  });

  const provider = new HeroSmsProvider();

  it("getBalance parses USD string to integer cents", async () => {
    const balance = await provider.getBalance();
    expect(balance.provider).toBe("herosms");
    expect(balance.currency).toBe("usd");
    expect(balance.balanceMinor).toBe(10000); // $100.00
  });

  it("buyNumber returns order id, phone, and cost in cents", async () => {
    const bought = await provider.buyNumber({ country: 234, service: "tg" });
    expect(bought.provider).toBe("herosms");
    expect(bought.orderId).toMatch(/^\d+$/);
    expect(bought.phoneNumber.startsWith("+")).toBe(true);
    expect(bought.costMinor).toBe(20); // $0.20
  });

  it("getStatus returns pending for a fresh order", async () => {
    const bought = await provider.buyNumber({ country: 234, service: "tg" });
    const status = await provider.getStatus(bought.orderId);
    expect(status.status).toBe("pending");
  });

  it("getStatus returns received with code after delivery", async () => {
    const bought = await provider.buyNumber({ country: 234, service: "tg" });
    // Deliver code via mock control endpoint
    await fetch(`${mock.url}/__mock/deliver_code`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: bought.orderId, code: "112233" }),
    });
    const status = await provider.getStatus(bought.orderId);
    expect(status.status).toBe("received");
    expect(status.code).toBe("112233");
  });

  it("cancel returns refunded before code arrives", async () => {
    const bought = await provider.buyNumber({ country: 234, service: "tg" });
    const result = await provider.cancel(bought.orderId);
    expect(result.refunded).toBe(true);
  });

  it("cancel is denied (no refund) after code arrives", async () => {
    const bought = await provider.buyNumber({ country: 234, service: "tg" });
    await fetch(`${mock.url}/__mock/deliver_code`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: bought.orderId, code: "999888" }),
    });
    const result = await provider.cancel(bought.orderId);
    expect(result.refunded).toBe(false);
  });

  it("throws NO_NUMBERS when out of stock (plain-text error, Zod-validated)", async () => {
    await fetch(`${mock.url}/__mock/set_no_numbers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    });
    await expect(provider.buyNumber({ country: 234, service: "tg" })).rejects.toThrow(ProviderError);
    try {
      await provider.buyNumber({ country: 234, service: "tg" });
    } catch (e) {
      expect((e as ProviderError).type).toBe("NO_NUMBERS");
    }
    // Restore
    await fetch(`${mock.url}/__mock/set_no_numbers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
  });
});

describe("Tiger SMS adapter (OTP-B) — plain-text V1 tokens", () => {
  let mock: MockServer;
  let restoreUrl: () => void;

  beforeAll(async () => {
    mock = await startTigersmsMock();
    restoreUrl = withMockUrl("TIGERSMS_MOCK_URL", `${mock.url}/stubs/handler_api.php`);
  });

  afterAll(async () => {
    restoreUrl();
    await mock.close();
  });

  const provider = new TigerSmsProvider();

  it("getBalance parses plain-text balance", async () => {
    const balance = await provider.getBalance();
    expect(balance.provider).toBe("tigersms");
    expect(balance.balanceMinor).toBe(10000); // $100.00
  });

  it("buyNumber parses ACCESS_NUMBER:<id>:<phone> token", async () => {
    const bought = await provider.buyNumber({ country: 234, service: "tg" });
    expect(bought.provider).toBe("tigersms");
    expect(bought.orderId).toMatch(/^\d+$/);
    expect(bought.phoneNumber.startsWith("+234")).toBe(true);
  });

  it("rejects non-numeric country (country=any returns BAD_COUNTRY)", async () => {
    await expect(provider.buyNumber({ country: 0, service: "tg" })).rejects.toThrow(ProviderError);
  });

  it("getStatus parses STATUS_WAIT_CODE token", async () => {
    const bought = await provider.buyNumber({ country: 234, service: "tg" });
    const status = await provider.getStatus(bought.orderId);
    expect(status.status).toBe("pending");
  });

  it("getStatus parses STATUS_OK:<code> token", async () => {
    const bought = await provider.buyNumber({ country: 234, service: "tg" });
    await fetch(`${mock.url}/__mock/deliver_code`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: bought.orderId, code: "445566" }),
    });
    const status = await provider.getStatus(bought.orderId);
    expect(status.status).toBe("received");
    expect(status.code).toBe("445566");
  });

  it("throws NO_NUMBERS when out of stock", async () => {
    await fetch(`${mock.url}/__mock/set_no_numbers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    });
    try {
      await provider.buyNumber({ country: 234, service: "tg" });
      expect.fail("should have thrown");
    } catch (e) {
      expect((e as ProviderError).type).toBe("NO_NUMBERS");
    }
    await fetch(`${mock.url}/__mock/set_no_numbers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
  });

  it("cancel returns EARLY_CANCEL_DENIED after code arrives", async () => {
    const bought = await provider.buyNumber({ country: 234, service: "tg" });
    await fetch(`${mock.url}/__mock/deliver_code`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: bought.orderId, code: "777666" }),
    });
    const result = await provider.cancel(bought.orderId);
    expect(result.refunded).toBe(false);
  });
});

describe("SMSPool adapter (OTP-C) — native REST + quirks", () => {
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

  const provider = new SmsPoolProvider();

  it("health check GET /up returns ok", async () => {
    const health = await provider.health();
    expect(health.ok).toBe(true);
    expect(health.status).toBe("ok");
  });

  it("getBalance parses USD string cleanly (never float)", async () => {
    const balance = await provider.getBalance();
    expect(balance.provider).toBe("smspool");
    expect(balance.currency).toBe("usd");
    expect(Number.isInteger(balance.balanceMinor)).toBe(true);
  });

  it("buyNumber reads integer cost_in_cents (not string cost)", async () => {
    const bought = await provider.buyNumber({ country: 234, service: "telegram", quantity: 1 });
    expect(bought.provider).toBe("smspool");
    expect(Number.isInteger(bought.costMinor)).toBe(true);
    expect(bought.costMinor).toBe(20); // $0.20 = 20 cents
    expect(bought.phoneNumber.startsWith("+")).toBe(true);
  });

  it("getStatus returns pending then received", async () => {
    const bought = await provider.buyNumber({ country: 234, service: "telegram" });
    const before = await provider.getStatus(bought.orderId);
    expect(before.status).toBe("pending");

    await fetch(`${mock.url}/__mock/deliver_code`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: bought.orderId, code: "101010" }),
    });
    const after = await provider.getStatus(bought.orderId);
    expect(after.status).toBe("received");
    expect(after.code).toBe("101010");
  });

  it("CANCEL TRAP: action 'refunded' when no code received", async () => {
    const bought = await provider.buyNumber({ country: 234, service: "telegram" });
    const result = await provider.cancel(bought.orderId);
    expect(result.action).toBe("refunded");
    expect(result.refunded).toBe(true);
  });

  it("CANCEL TRAP: action 'archived' (NO refund) when code already arrived", async () => {
    const bought = await provider.buyNumber({ country: 234, service: "telegram" });
    // Deliver code first
    await fetch(`${mock.url}/__mock/deliver_code`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: bought.orderId, code: "202020" }),
    });
    const result = await provider.cancel(bought.orderId);
    // Both return success:1 — must inspect action
    expect(result.action).toBe("archived");
    expect(result.refunded).toBe(false);
  });

  it("Idempotency-Key: replay returns original response", async () => {
    // First purchase with a known key
    const key = `test-idem-${Date.now()}`;
    const first = await provider.buyNumber({ country: 234, service: "telegram" });
    expect(first.orderId).toBeDefined();
    // (The adapter generates its own key per call; this test verifies the mock
    //  honors replay by checking a direct request with the same key)
    const res1 = await fetch(`${mock.url}/purchase/sms`, {
      method: "POST",
      headers: {
        "Authorization": "Bearer test",
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": key,
      },
      body: new URLSearchParams({ response: "v2", service: "telegram", country: "234", quantity: "1" }),
    });
    const body1 = await res1.json();
    const res2 = await fetch(`${mock.url}/purchase/sms`, {
      method: "POST",
      headers: {
        "Authorization": "Bearer test",
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": key,
      },
      body: new URLSearchParams({ response: "v2", service: "telegram", country: "234", quantity: "1" }),
    });
    const body2 = await res2.json();
    expect(res2.headers.get("Idempotent-Replay")).toBe("true");
    expect(body1.orders[0].id).toBe(body2.orders[0].id); // same order, not bought twice
  });

  it("mixed HTTP 200 failure: success:0 with typed error", async () => {
    await fetch(`${mock.url}/__mock/set_out_of_stock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    });
    try {
      await provider.buyNumber({ country: 234, service: "telegram" });
      expect.fail("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(ProviderError);
      expect((e as ProviderError).type).toBe("OUT_OF_STOCK");
    }
    await fetch(`${mock.url}/__mock/set_out_of_stock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
  });

  it("getActiveOrders batch polling returns pending orders", async () => {
    await provider.buyNumber({ country: 234, service: "telegram" });
    const active = await provider.getActiveOrders();
    expect(Array.isArray(active)).toBe(true);
    expect(active.length).toBeGreaterThan(0);
    expect(active[0].status).toBe(1); // pending
  });
});
