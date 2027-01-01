import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../schema";

/**
 * SAFETY: these tests TRUNCATE tables. They must NEVER run against the shared
 * dev database (`allotp` on :5433 — it holds the owner's account) or any
 * database not explicitly named for testing. Default + enforced target:
 * `allotp_test` (create once with: createdb / psql, then apply migrations via
 * `DATABASE_URL=postgres://allotp:allotp@localhost:5433/allotp_test node scripts/migrate.mjs`).
 */
const DEFAULT_TEST_DATABASE_URL =
  "postgres://allotp:allotp@localhost:5433/allotp_test";

function assertTestDatabase(connectionString: string): void {
  // Reject the shared dev DB and anything that is not clearly a test database.
  // P2-11 (mistake-hunt): parse the database from the URL PATHNAME — a naive
  // split("/") let query/fragment bypasses through (`…/allotp?x=test` passed
  // the /test/ check while pg connected to `allotp`).
  let db = "";
  try {
    db = new URL(connectionString).pathname.replace(/^\//, "");
  } catch {
    db = connectionString.split("/").pop() ?? "";
  }
  if (db === "allotp" || db === "postgres" || db === "template1") {
    throw new Error(
      `Refusing to run destructive tests against database "${db}". ` +
        `Use a dedicated test database (default: allotp_test) via DATABASE_URL.`,
    );
  }
  if (!/test/i.test(db)) {
    throw new Error(
      `Database "${db}" does not look like a test database (name must contain "test"). ` +
        `Set DATABASE_URL to your test database, e.g. ${DEFAULT_TEST_DATABASE_URL}.`,
    );
  }
}

const connectionString =
  process.env.DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL;
assertTestDatabase(connectionString);

export const pool = new Pool({ connectionString });

export const db = drizzle(pool, { schema });

export async function truncateTables() {
  await pool.query(
    "TRUNCATE TABLE ledger_entries, idempotency_keys, orders, wallets, pricing_rules, \"user\" RESTART IDENTITY CASCADE",
  );
}

export async function seedPricingRules() {
  await pool.query(`
    INSERT INTO pricing_rules (id, category, tier, service_key, country_code, flat_fee_kobo, markup_bps, rounding_step_kobo, fixed_override_kobo, is_active, updated_at) VALUES
      ('otp-standard', 'otp', 'standard', NULL, NULL, 40000, 5000, 5000, NULL, 1, NOW()),
      ('otp-premium', 'otp', 'premium', NULL, NULL, 70000, 6000, 10000, NULL, 1, NOW()),
      ('rental-standard', 'rental', 'standard', NULL, NULL, 50000, 3500, 10000, NULL, 1, NOW()),
      ('rental-premium', 'rental', 'premium', NULL, NULL, 100000, 4500, 10000, NULL, 1, NOW()),
      ('smm-standard', 'smm', 'standard', NULL, NULL, 10000, 4000, 1000, NULL, 1, NOW()),
      ('smm-premium', 'smm', 'premium', NULL, NULL, 25000, 5500, 5000, NULL, 1, NOW())
    ON CONFLICT (id) DO NOTHING;
  `);
}

export async function createUser(userId: string) {
  await pool.query(
    `INSERT INTO "user" (id, email, "createdAt", "updatedAt")
     VALUES ($1, $2, NOW(), NOW())
     ON CONFLICT (id) DO NOTHING`,
    [userId, `${userId}@test.com`],
  );
}

export async function createWallet(userId: string, availableKobo: bigint) {
  await createUser(userId);
  const { rows } = await pool.query(
    `INSERT INTO wallets (user_id, available_kobo, held_kobo)
     VALUES ($1, $2, $3)
     RETURNING id, user_id, available_kobo, held_kobo`,
    [userId, availableKobo.toString(), 0n],
  );
  return rows[0];
}

export async function getWallet(walletId: string) {
  const { rows } = await pool.query(
    "SELECT id, user_id, available_kobo, held_kobo FROM wallets WHERE id = $1",
    [walletId],
  );
  return rows[0];
}

export async function countLedgerEntries(walletId: string) {
  const { rows } = await pool.query(
    "SELECT COUNT(*) AS c FROM ledger_entries WHERE wallet_id = $1",
    [walletId],
  );
  return Number(rows[0].c);
}

export async function sumLedgerAmounts(walletId: string) {
  const { rows } = await pool.query(
    "SELECT COALESCE(SUM(amount_kobo), 0) AS s FROM ledger_entries WHERE wallet_id = $1",
    [walletId],
  );
  return BigInt(rows[0].s);
}

export async function insertIdempotencyKey(key: string, provider: string, eventId: string, status = "pending") {
  await pool.query(
    `INSERT INTO idempotency_keys (key, provider, event_id, status)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (key) DO UPDATE SET provider = $2, event_id = $3, status = $4`,
    [key, provider, eventId, status],
  );
}
