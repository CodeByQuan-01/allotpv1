import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { idempotencyKeys } from "./schema";

type Db = NodePgDatabase<any>;

/**
 * Claim an idempotency key within a transaction. Returns true if this caller
 * is the first to process the event (should proceed), false if it was already
 * processed (should return 200 OK immediately and do nothing).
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
  const existing = await db
    .select()
    .from(idempotencyKeys)
    .where(eq(idempotencyKeys.key, input.key))
    .for("update");

  if (existing.length > 0) {
    const record = existing[0];
    return record.status !== "processed";
  }

  await db.insert(idempotencyKeys).values({
    key: input.key,
    provider: input.provider,
    eventId: input.eventId,
    status: "pending",
  });

  return true;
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
