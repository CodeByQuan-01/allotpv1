import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { and, eq } from "drizzle-orm";
import { idempotencyKeys } from "./schema";

type Db = NodePgDatabase<any>;

/**
 * Claim an idempotency key. Returns true ONLY for the caller that may
 * proceed to process the event (should return 200 OK after handling);
 * false means "do nothing" (duplicate / in-flight elsewhere).
 *
 * P2-1 (mistake-hunt rewrite): the old implementation was
 *   SELECT ... FOR UPDATE (outside a transaction — the lock died with the
 *   autocommit statement) → check-then-insert (raced into PK violations /
 *   500s) → `status !== 'processed'` (a PENDING key re-claimed true, so
 *   concurrent duplicates BOTH proceeded).
 *
 * New semantics — race-free, one statement per decision:
 *   1. INSERT ... ON CONFLICT DO NOTHING RETURNING → a row comes back only
 *      for the FIRST claimer → proceed.
 *   2. Otherwise the key exists: re-claim ONLY a FAILED attempt (flip to
 *      pending + proceed — provider retries after a 5xx are legitimate).
 *      'processed' → duplicate, skip. 'pending' → another worker is
 *      processing it RIGHT NOW, skip (exact-once).
 *
 * Duplicate already-processed webhooks return 200 OK immediately and do
 * nothing; on DB errors the caller returns 5xx so the provider retries.
 */
export async function claimIdempotencyKey(
  db: Db,
  input: {
    key: string;
    provider: string;
    eventId: string;
  },
): Promise<boolean> {
  const inserted = await db
    .insert(idempotencyKeys)
    .values({
      key: input.key,
      provider: input.provider,
      eventId: input.eventId,
      status: "pending",
    })
    .onConflictDoNothing()
    .returning({ key: idempotencyKeys.key });

  if (inserted.length > 0) return true; // first claim — proceed

  // Key exists — retry-after-failure only. The conditional update IS the
  // race lock: two concurrent reclaimers, only one flips failed→pending.
  const reclaimed = await db
    .update(idempotencyKeys)
    .set({ status: "pending", processedAt: null })
    .where(
      and(
        eq(idempotencyKeys.key, input.key),
        eq(idempotencyKeys.status, "failed"),
      ),
    )
    .returning({ key: idempotencyKeys.key });

  return reclaimed.length > 0;
}

export async function markIdempotencyKeyProcessed(
  db: Db,
  key: string,
): Promise<void> {
  await db
    .update(idempotencyKeys)
    .set({
      status: "processed",
      processedAt: new Date(),
    })
    .where(eq(idempotencyKeys.key, key));
}

export async function markIdempotencyKeyFailed(
  db: Db,
  key: string,
): Promise<void> {
  await db
    .update(idempotencyKeys)
    .set({
      status: "failed",
      processedAt: new Date(),
    })
    .where(eq(idempotencyKeys.key, key));
}
