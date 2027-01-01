import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@allotp/db";
import { releaseHold } from "../otp/dispatch";

/**
 * H-1 regression (DAST 2026-12-29): releaseHold must move held → available on
 * REAL Postgres. Pre-fix, raw sql`${bigintValue}` templates interpolated
 * untyped params and PG threw 42725 "operator is not unique: unknown + unknown"
 * — every refund/release path crashed and holds leaked forever (live-verified:
 * a failed dispatch stranded 90,000 kobo in `held`).
 *
 * Runs against a DEDICATED TEST DB with unique fixture rows; self-cleaning.
 * Skipped when DATABASE_URL is unset.
 */
const DATABASE_URL = process.env.DATABASE_URL;

// SAFETY: fixtures must never land in the shared dev database (`allotp`).
if (DATABASE_URL) {
  // P2-11: parse the database from the URL pathname (query/fragment bypass-safe).
  let dbName = "";
  try {
    dbName = new URL(DATABASE_URL).pathname.replace(/^\//, "");
  } catch {
    dbName = DATABASE_URL.split("/").pop() ?? "";
  }
  if (!/test/i.test(dbName)) {
    throw new Error(
      `Refusing to run release-hold tests against database "${dbName}". ` +
        `Point DATABASE_URL at a test database (name must contain "test"), ` +
        `e.g. postgres://allotp:allotp@localhost:5433/allotp_test.`,
    );
  }
}

describe.skipIf(!DATABASE_URL)("releaseHold (H-1 regression, real PG)", () => {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const userId = `release-hold-test-${suffix}`;
  let walletId = "";
  let orderId = "";

  beforeAll(async () => {
    await db
      .insert(schema.user)
      .values({ id: userId, email: `${userId}@test.local` })
      .onConflictDoNothing();

    // Mimic the DAST evidence state: 500k available, 180k held.
    const [w] = await db
      .insert(schema.wallets)
      .values({ userId, availableKobo: 500000n, heldKobo: 180000n })
      .returning({ id: schema.wallets.id });
    walletId = w.id;

    const [o] = await db
      .insert(schema.orders)
      .values({
        userId,
        status: "pending",
        upstreamCostMinor: 20n,
        fxRateMicroNgN: 1_568_000_000n,
        pricingTier: "standard",
        flatFeeKobo: 40000n,
        markupBps: 5000,
        landedCostKobo: 31400n,
        chargedKobo: 90000n,
      })
      .returning({ id: schema.orders.id });
    orderId = o.id;
  });

  afterAll(async () => {
    await db.delete(schema.orders).where(eq(schema.orders.id, orderId));
    await db
      .delete(schema.ledgerEntries)
      .where(eq(schema.ledgerEntries.walletId, walletId));
    await db.delete(schema.wallets).where(eq(schema.wallets.id, walletId));
    await db.delete(schema.user).where(eq(schema.user.id, userId));
  });

  it("moves held → available, marks the order released, appends a ledger entry", async () => {
    await releaseHold(orderId, walletId, 90000n, "provider_error");

    const [w] = await db
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.id, walletId));
    expect(w.availableKobo).toBe(590000n); // 500000 + 90000
    expect(w.heldKobo).toBe(90000n); // 180000 - 90000

    const [o] = await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.id, orderId));
    expect(o.status).toBe("released");
    expect(o.reasonCode).toBe("provider_error");

    const entries = await db
      .select()
      .from(schema.ledgerEntries)
      .where(eq(schema.ledgerEntries.walletId, walletId));
    expect(entries).toHaveLength(1);
    expect(entries[0].type).toBe("release");
    expect(entries[0].amountKobo).toBe(90000n);
  });

  it("clamps held at zero when releasing more than is held (GREATEST parity)", async () => {
    // held is 90000 after test 1; release 200000 → held 0, available +200000.
    await releaseHold(orderId, walletId, 200000n, "otp_expired");

    const [w] = await db
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.id, walletId));
    expect(w.heldKobo).toBe(0n);
    expect(w.availableKobo).toBe(790000n);
  });
});