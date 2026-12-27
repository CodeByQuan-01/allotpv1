import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  claimIdempotencyKey,
  markIdempotencyKeyProcessed,
} from "../idempotency";
import { pool, db, truncateTables, insertIdempotencyKey } from "./setup";

describe("duplicate-webhook idempotency", () => {
  const KEY = "evt_duplicate_test_1";
  const PROVIDER = "bachs";
  const EVENT_ID = "evt_duplicate_test_1";

  beforeAll(async () => {
    await truncateTables();
  });

  afterAll(async () => {
    await pool.end();
  });

  it("first claim returns true (proceed), duplicate claim returns false (do nothing)", async () => {
    // Fresh key — first claim should proceed
    const first = await claimIdempotencyKey(db, {
      key: KEY,
      provider: PROVIDER,
      eventId: EVENT_ID,
    });
    expect(first).toBe(true);

    // Mark it processed (simulating successful webhook handling)
    await markIdempotencyKeyProcessed(db, KEY);

    // Duplicate claim — already processed, should NOT proceed
    const second = await claimIdempotencyKey(db, {
      key: KEY,
      provider: PROVIDER,
      eventId: EVENT_ID,
    });
    expect(second).toBe(false);
  });

  it("a pending (not yet processed) key can be claimed", async () => {
    const KEY2 = "evt_duplicate_test_2";
    await insertIdempotencyKey(KEY2, PROVIDER, "evt_duplicate_test_2", "pending");

    const result = await claimIdempotencyKey(db, {
      key: KEY2,
      provider: PROVIDER,
      eventId: "evt_duplicate_test_2",
    });
    expect(result).toBe(true);
  });
});
