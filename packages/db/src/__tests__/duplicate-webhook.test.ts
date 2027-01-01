import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  claimIdempotencyKey,
  markIdempotencyKeyProcessed,
  markIdempotencyKeyFailed,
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

  // P2-1 semantics: a PENDING key means another caller is processing it
  // RIGHT NOW — a concurrent duplicate must NOT proceed (the old
  // implementation re-claimed pending as true → both proceeded).
  it("a pending (in-flight) key cannot be re-claimed", async () => {
    const KEY2 = "evt_duplicate_test_2";
    await insertIdempotencyKey(KEY2, PROVIDER, "evt_duplicate_test_2", "pending");

    const result = await claimIdempotencyKey(db, {
      key: KEY2,
      provider: PROVIDER,
      eventId: "evt_duplicate_test_2",
    });
    expect(result).toBe(false);
  });

  it("concurrent claims of a fresh key: exactly one proceeds", async () => {
    const KEY3 = "evt_duplicate_test_3";
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        claimIdempotencyKey(db, {
          key: KEY3,
          provider: PROVIDER,
          eventId: "evt_duplicate_test_3",
        }),
      ),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("a failed attempt can be reclaimed (provider retry after 5xx)", async () => {
    const KEY4 = "evt_duplicate_test_4";
    const first = await claimIdempotencyKey(db, {
      key: KEY4,
      provider: PROVIDER,
      eventId: "evt_duplicate_test_4",
    });
    expect(first).toBe(true);
    await markIdempotencyKeyFailed(db, KEY4);

    // Retry re-claims and proceeds (flips failed → pending).
    const retry = await claimIdempotencyKey(db, {
      key: KEY4,
      provider: PROVIDER,
      eventId: "evt_duplicate_test_4",
    });
    expect(retry).toBe(true);

    // …and a SECOND concurrent duplicate while the retry is in flight
    // (pending again) must NOT proceed.
    const dup = await claimIdempotencyKey(db, {
      key: KEY4,
      provider: PROVIDER,
      eventId: "evt_duplicate_test_4",
    });
    expect(dup).toBe(false);

    await markIdempotencyKeyProcessed(db, KEY4);
  });
});
