import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Pool } from "pg";
import { eq } from "drizzle-orm";
import { db, schema } from "@allotp/db";
import {
  dispatchSmmOrder,
  SmDispatchError,
  type SmDispatchParams,
  type SmmProvider,
  type SmmProviderName,
} from "../smm/dispatch";

/**
 * P2-18 regression: concurrent duplicate SMM orders for the same
 * metric + normalized link must NOT both pass the overlap check.
 *
 * The hold transaction now takes pg_advisory_xact_lock(hashtext(metric|link))
 * FIRST and re-runs the in-flight overlap check under that lock. Two truly
 * concurrent dispatches must serialize: exactly one places a hold + order;
 * the other throws SmDispatchError "duplicate_in_flight" (no wallet mutation).
 *
 * Determinism trick: a separate connection holds a row lock (FOR UPDATE) on
 * the wallet inside an open transaction, so dispatch A blocks inside the
 * transaction WHILE HOLDING the advisory lock. Dispatch B can then be proven
 * (via pg_locks) to be waiting on the advisory lock before we release.
 *
 * Runs against the dedicated test database only; self-cleaning.
 */
const DATABASE_URL = process.env.DATABASE_URL;

// SAFETY: fixtures must never land in the shared dev database (`allotp`).
if (DATABASE_URL) {
  const dbName = DATABASE_URL.split("/").pop() ?? "";
  if (!/test/i.test(dbName)) {
    throw new Error(
      `Refusing to run P2-18 tests against database "${dbName}". ` +
        `Point DATABASE_URL at a test database (name must contain "test"), ` +
        `e.g. postgres://allotp:allotp@localhost:5433/allotp_test.`,
    );
  }
}

/** Minimal SMM panel double — add() always succeeds with a fake order id. */
function mockSmmProvider(name: SmmProviderName): SmmProvider {
  return {
    name,
    mode: "mock",
    async getServices() {
      return [];
    },
    async add() {
      return { provider: name, orderId: 987654 };
    },
    async getStatus(orderId) {
      return {
        provider: name,
        orderId,
        status: "Pending",
        startCount: "0",
        remains: "0",
        charge: "0",
      };
    },
    async getBatchStatus() {
      return {};
    },
    async cancel() {
      return [];
    },
    async refill() {
      return [];
    },
    async getBalance() {
      return {
        provider: name,
        currency: "USD",
        balanceMicroUsd: 1_000_000n,
        fetchedAt: new Date(),
      };
    },
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe.skipIf(!DATABASE_URL)("dispatchSmmOrder duplicate race (P2-18, real PG)", () => {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const userId = `smm-dup-test-${suffix}`;
  const metric = "instagram_followers";
  const link = `https://instagram.com/p/${suffix}`;
  let walletId = "";

  const initialAvailable = 10_000_000n;

  let blocker: Pool | null = null;
  let blockerClient: import("pg").PoolClient | null = null;

  function baseParams(): SmDispatchParams {
    return {
      userId,
      walletId,
      metric,
      link,
      quantity: 100,
      japServiceId: 1001,
      japRateMicroUsd: 1_000_000n, // $1 / 1000 → $0.10 for qty 100
      moreThanPanelServiceId: 2001,
      moreThanPanelRateMicroUsd: 1_000_000n,
      fxRateMicroNgN: 1_500_000_000n,
      spreadBps: 1200,
      pricingTier: "standard",
      flatFeeKobo: 5000n,
      markupBps: 5000,
      providers: {
        jap: mockSmmProvider("jap"),
        morethanpanel: mockSmmProvider("morethanpanel"),
      },
    };
  }

  beforeAll(async () => {
    await db
      .insert(schema.user)
      .values({ id: userId, email: `${userId}@test.local` })
      .onConflictDoNothing();

    const [w] = await db
      .insert(schema.wallets)
      .values({ userId, availableKobo: initialAvailable, heldKobo: 0n })
      .returning({ id: schema.wallets.id });
    walletId = w.id;
  });

  afterAll(async () => {
    // Release the blocker even if the test failed mid-way.
    try {
      if (blockerClient) await blockerClient.query("ROLLBACK").catch(() => {});
      if (blockerClient) blockerClient.release();
      if (blocker) await blocker.end();
    } finally {
      blocker = null;
      blockerClient = null;
    }
    await db.delete(schema.smmOrders).where(eq(schema.smmOrders.userId, userId));
    await db
      .delete(schema.ledgerEntries)
      .where(eq(schema.ledgerEntries.walletId, walletId));
    await db.delete(schema.wallets).where(eq(schema.wallets.id, walletId));
    await db.delete(schema.user).where(eq(schema.user.id, userId));
  });

  it("serializes two concurrent duplicate orders: one hold, one duplicate_in_flight", async () => {
    // A second connection holds the wallet row lock inside an open tx. The
    // first dispatch can then block on the wallet FOR UPDATE while already
    // holding the advisory lock — proving the serialization point.
    blocker = new Pool({ connectionString: DATABASE_URL, max: 2 });
    blockerClient = await blocker.connect();
    await blockerClient.query("BEGIN");
    await blockerClient.query(
      "SELECT id FROM wallets WHERE id = $1 FOR UPDATE",
      [walletId],
    );

    const dispatchA = dispatchSmmOrder(baseParams());

    // Give A time to take the advisory lock and block on the wallet row lock.
    await sleep(400);

    const dispatchB = dispatchSmmOrder(baseParams());

    // Prove B is actually waiting on the advisory lock (not merely racing).
    const observer = new Pool({ connectionString: DATABASE_URL, max: 2 });
    try {
      const deadline = Date.now() + 8_000;
      let waiting = 0;
      while (Date.now() < deadline) {
        const r = await observer.query(
          "SELECT COUNT(*)::int AS c FROM pg_locks WHERE locktype = 'advisory' AND NOT granted",
        );
        waiting = r.rows[0].c as number;
        if (waiting > 0) break;
        await sleep(100);
      }
      expect(waiting, "B never blocked on the advisory lock").toBeGreaterThan(0);
    } finally {
      await observer.end();
    }

    // Release the wallet row lock → A's transaction completes, then B's
    // re-check under the advisory lock sees A's in-flight order.
    await blockerClient.query("ROLLBACK");

    const results = await Promise.allSettled([dispatchA, dispatchB]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const failure = rejected[0].reason;
    expect(failure).toBeInstanceOf(SmDispatchError);
    expect((failure as SmDispatchError).type).toBe("duplicate_in_flight");

    // Exactly ONE order + ONE hold landed (no double-spend, no stray rows).
    const orders = await db
      .select({ id: schema.smmOrders.id, status: schema.smmOrders.status })
      .from(schema.smmOrders)
      .where(eq(schema.smmOrders.userId, userId));
    expect(orders).toHaveLength(1);
    expect(orders[0].status).toBe("pending");

    const winner = fulfilled[0].value;
    const chargedKobo = BigInt(winner.chargedKobo);

    const [w] = await db
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.id, walletId));
    expect(w.availableKobo).toBe(initialAvailable - chargedKobo);
    expect(w.heldKobo).toBe(chargedKobo); // exactly one hold — the loser added none

    const holds = await db
      .select()
      .from(schema.ledgerEntries)
      .where(eq(schema.ledgerEntries.walletId, walletId));
    expect(holds).toHaveLength(1);
    expect(holds[0].type).toBe("hold");
    expect(holds[0].amountKobo).toBe(chargedKobo);
  }, 20_000);
});