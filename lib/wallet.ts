import { db, schema } from "@allotp/db";
import { eq } from "drizzle-orm";

/**
 * Get the user's wallet, creating an empty one if it doesn't exist yet.
 *
 * The Bachs webhook also creates wallets on first deposit; this covers the
 * case where a user reaches an order/deposit flow before any deposit landed.
 * Handles the create race (unique user_id) by re-selecting on conflict.
 */
export async function getOrCreateWallet(userId: string) {
  const [existing] = await db
    .select()
    .from(schema.wallets)
    .where(eq(schema.wallets.userId, userId))
    .limit(1);
  if (existing) return existing;

  try {
    const [wallet] = await db
      .insert(schema.wallets)
      .values({ userId, availableKobo: 0n, heldKobo: 0n })
      .returning();
    return wallet;
  } catch {
    // Race: another request created it between our select and insert.
    const [wallet] = await db
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.userId, userId))
      .limit(1);
    return wallet;
  }
}
