import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { Pool } from "pg";
import {
  routeThroughWaterfall,
  type FailoverHop,
} from "../otp/waterfall";
import {
  resetCircuits,
  recordFailure,
} from "../otp/circuit-breaker";
import {
  type OtpProvider,
  type OtpProviderName,
  type BuyNumberParams,
  type BoughtNumber,
  ProviderError,
} from "../otp/types";

/**
 * Waterfall routing tests (OTP-A → OTP-B → OTP-C, strictly pre-dispatch).
 *
 * Verifies:
 * - First healthy provider wins (no hops)
 * - Insufficient cached balance → failover to next tier
 * - Circuit breaker cooldown → failover to next tier
 * - Pre-order refusal (NO_NUMBERS) → failover to next tier
 * - Every failover hop is logged to failover_audit_events
 *
 * Uses the real Postgres DB for provider_balances reads and
 * failover_audit_events writes.
 */

/**
 * SAFETY: clearTables() DELETEs provider_balances / provider_circuits /
 * failover_audit_events. Never run against the shared dev database (`allotp`)
 * — default + enforced target is the dedicated test database `allotp_test`.
 */
const TEST_DATABASE_URL = "postgres://allotp:allotp@localhost:5433/allotp_test";
const waterfallDatabaseUrl = process.env.DATABASE_URL ?? TEST_DATABASE_URL;
// P2-11: parse the database from the URL pathname (query/fragment bypass-safe).
let waterfallDbName = "";
try {
  waterfallDbName = new URL(waterfallDatabaseUrl).pathname.replace(/^\//, "");
} catch {
  waterfallDbName = waterfallDatabaseUrl.split("/").pop() ?? "";
}
if (!/test/i.test(waterfallDbName)) {
  throw new Error(
    `Refusing to run waterfall tests against database "${waterfallDbName}" ` +
      `(it DELETEs provider operational tables). Use a test database, e.g. ${TEST_DATABASE_URL}.`,
  );
}

const pool = new Pool({ connectionString: waterfallDatabaseUrl });

/** A fake provider whose buyNumber behavior is scripted per test. */
function fakeProvider(
  name: OtpProviderName,
  behavior: () => Promise<BoughtNumber> | BoughtNumber,
): OtpProvider {
  return {
    name,
    mode: "mock",
    async getBalance() {
      return { provider: name, currency: "usd", balanceMinor: 10000, fetchedAt: new Date() };
    },
    async buyNumber(_params: BuyNumberParams) {
      return behavior();
    },
    async getStatus() {
      return { provider: name, orderId: "x", status: "pending" as const };
    },
    async cancel() {
      return { provider: name, orderId: "x", refunded: false };
    },
  };
}

function successProvider(name: OtpProviderName): OtpProvider {
  return fakeProvider(name, () => ({
    provider: name,
    orderId: `${name}-order-1`,
    phoneNumber: "+2348000000000",
    costMinor: 20,
  }));
}

async function seedBalance(provider: OtpProviderName, balanceMinor: number, ageMs = 0): Promise<void> {
  const fetchedAt = new Date(Date.now() - ageMs);
  await pool.query(
    `INSERT INTO provider_balances (provider, currency, balance_minor, fetched_at)
     VALUES ($1, 'usd', $2, $3)
     ON CONFLICT (provider) DO UPDATE SET balance_minor = $2, fetched_at = $3`,
    [provider, balanceMinor, fetchedAt],
  );
}

async function clearTables(): Promise<void> {
  await pool.query("DELETE FROM failover_audit_events");
  await pool.query("DELETE FROM provider_balances");
  await pool.query("DELETE FROM provider_circuits");
}

async function countFailoverEvents(): Promise<number> {
  const r = await pool.query("SELECT COUNT(*) AS c FROM failover_audit_events");
  return Number(r.rows[0].c);
}

beforeAll(() => {
  process.env.PROVIDER_MODE_HEROSMS = "mock";
  process.env.PROVIDER_MODE_TIGERSMS = "mock";
  process.env.PROVIDER_MODE_SMSPOOL = "mock";
});

afterAll(async () => {
  await pool.end();
});

beforeEach(async () => {
  await clearTables();
  resetCircuits();
});

describe("3-tier waterfall routing", () => {
  it("first healthy provider wins with no hops", async () => {
    // All providers fresh + well-funded
    await seedBalance("herosms", 10000);
    await seedBalance("tigersms", 10000);
    await seedBalance("smspool", 10000);

    const providers: Record<OtpProviderName, OtpProvider> = {
      herosms: successProvider("herosms"),
      tigersms: successProvider("tigersms"),
      smspool: successProvider("smspool"),
    };

    const result = await routeThroughWaterfall({ providers }, { country: 234, service: "tg", maxPriceMinor: 50 });

    expect(result.bought.provider).toBe("herosms");
    expect(result.hops).toHaveLength(0);
  });

  it("fails over on insufficient cached balance", async () => {
    // herosms underfunded (below maxPrice + $2 safety floor), tigersms funded
    await seedBalance("herosms", 100); // $1.00 — below $0.50 + $2.00 floor
    await seedBalance("tigersms", 10000);
    await seedBalance("smspool", 10000);

    const providers: Record<OtpProviderName, OtpProvider> = {
      herosms: successProvider("herosms"),
      tigersms: successProvider("tigersms"),
      smspool: successProvider("smspool"),
    };

    const result = await routeThroughWaterfall({ providers }, { country: 234, service: "tg", maxPriceMinor: 50 });

    expect(result.bought.provider).toBe("tigersms");
    expect(result.hops).toHaveLength(1);
    expect(result.hops[0].reason).toBe("insufficient_balance");
    expect(result.hops[0].from).toBe("herosms");
    expect(result.hops[0].to).toBe("tigersms");

    // Failover hop logged to audit table
    expect(await countFailoverEvents()).toBe(1);
  });

  it("fails over on stale balance (> 30 min)", async () => {
    // herosms balance is stale (45 min old)
    await seedBalance("herosms", 10000, 45 * 60 * 1000);
    await seedBalance("tigersms", 10000);
    await seedBalance("smspool", 10000);

    const providers: Record<OtpProviderName, OtpProvider> = {
      herosms: successProvider("herosms"),
      tigersms: successProvider("tigersms"),
      smspool: successProvider("smspool"),
    };

    const result = await routeThroughWaterfall({ providers }, { country: 234, service: "tg", maxPriceMinor: 50 });

    expect(result.bought.provider).toBe("tigersms");
    expect(result.hops[0].reason).toBe("stale_balance");
  });

  it("fails over when provider is in circuit breaker cooldown", async () => {
    await seedBalance("herosms", 10000);
    await seedBalance("tigersms", 10000);
    await seedBalance("smspool", 10000);

    // Trip herosms into cooldown (3 consecutive breaker errors)
    const err = new ProviderError("network_error", "conn refused", undefined, "herosms");
    recordFailure("herosms", err);
    recordFailure("herosms", err);
    recordFailure("herosms", err);

    const providers: Record<OtpProviderName, OtpProvider> = {
      herosms: successProvider("herosms"),
      tigersms: successProvider("tigersms"),
      smspool: successProvider("smspool"),
    };

    const result = await routeThroughWaterfall({ providers }, { country: 234, service: "tg", maxPriceMinor: 50 });

    expect(result.bought.provider).toBe("tigersms");
    expect(result.hops[0].reason).toBe("circuit_breaker_cooldown");
  });

  it("fails over on pre-order refusal (NO_NUMBERS)", async () => {
    await seedBalance("herosms", 10000);
    await seedBalance("tigersms", 10000);
    await seedBalance("smspool", 10000);

    const providers: Record<OtpProviderName, OtpProvider> = {
      // herosms refuses pre-dispatch (no numbers) → failover
      herosms: fakeProvider("herosms", () => {
        throw new ProviderError("NO_NUMBERS", "no numbers", 200, "herosms");
      }),
      tigersms: successProvider("tigersms"),
      smspool: successProvider("smspool"),
    };

    const result = await routeThroughWaterfall({ providers }, { country: 234, service: "tg", maxPriceMinor: 50 });

    expect(result.bought.provider).toBe("tigersms");
    expect(result.hops[0].reason).toBe("pre_order_refusal");
  });

  it("throws when all tiers fail pre-dispatch", async () => {
    await seedBalance("herosms", 10000);
    await seedBalance("tigersms", 10000);
    await seedBalance("smspool", 10000);

    const failAll = (name: OtpProviderName) =>
      fakeProvider(name, () => {
        throw new ProviderError("NO_NUMBERS", "no numbers", 200, name);
      });

    const providers: Record<OtpProviderName, OtpProvider> = {
      herosms: failAll("herosms"),
      tigersms: failAll("tigersms"),
      smspool: failAll("smspool"),
    };

    await expect(
      routeThroughWaterfall({ providers }, { country: 234, service: "tg", maxPriceMinor: 50 }),
    ).rejects.toThrow(ProviderError);

    // 2 failover hops logged (A→B, B→C)
    expect(await countFailoverEvents()).toBe(2);
  });

  it("does NOT fail over on non-failover errors (e.g. INVALID_KEY)", async () => {
    await seedBalance("herosms", 10000);
    await seedBalance("tigersms", 10000);

    const providers: Record<OtpProviderName, OtpProvider> = {
      herosms: fakeProvider("herosms", () => {
        throw new ProviderError("INVALID_KEY", "bad key", 401, "herosms");
      }),
      tigersms: successProvider("tigersms"),
      smspool: successProvider("smspool"),
    };

    // INVALID_KEY is not in FAILOVER_ERROR_TYPES → rethrow, no failover
    await expect(
      routeThroughWaterfall({ providers }, { country: 234, service: "tg", maxPriceMinor: 50 }),
    ).rejects.toThrow(ProviderError);
  });
});
