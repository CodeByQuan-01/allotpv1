import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { debitWalletLocked } from "../ledger";
import { pool, db, truncateTables, createWallet } from "./setup";

const WALLET_USER_ID = "user-double-spend-1";
const INITIAL_KABO = 10_000n;
const DEBIT_KABO = 6_000n;

async function walletIdForUser(userId: string) {
  const { rows } = await pool.query(
    "SELECT id FROM wallets WHERE user_id = $1",
    [userId],
  );
  return rows[0].id;
}

describe("concurrent double-spend guard", () => {
  beforeAll(async () => {
    await truncateTables();
    await createWallet(WALLET_USER_ID, INITIAL_KABO);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("allows only one concurrent debit of the same wallet", async () => {
    const walletId = await walletIdForUser(WALLET_USER_ID);

    // Launch 8 concurrent debits of 6000 kobo against a 10000 kobo wallet.
    // Only one can succeed (10000 - 6000 = 4000 < 6000 for any second attempt).
    const results = await Promise.all(
      Array.from({ length: 8 }).map(() =>
        debitWalletLocked(db, walletId, DEBIT_KABO),
      ),
    );

    const successes = results.filter((r) => r !== null);
    const failures = results.filter((r) => r === null);

    // Exactly one debit should succeed
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(7);

    // Wallet should now have 10000 - 6000 = 4000 available
    const { rows } = await pool.query(
      "SELECT available_kobo FROM wallets WHERE id = $1",
      [walletId],
    );
    expect(BigInt(rows[0].available_kobo)).toBe(INITIAL_KABO - DEBIT_KABO);
  });
});
