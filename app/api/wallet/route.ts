import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db, schema } from "@allotp/db";
import { eq } from "drizzle-orm";

/**
 * GET /api/wallet — the authenticated user's wallet balance.
 *
 * Returns integer kobo (as strings — never floats). A user without a wallet
 * yet (no deposits) gets a zero balance; the wallet is created on first
 * deposit by the Bachs webhook.
 */
export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [wallet] = await db
    .select()
    .from(schema.wallets)
    .where(eq(schema.wallets.userId, session.user.id))
    .limit(1);

  return NextResponse.json({
    availableKobo: wallet ? (wallet.availableKobo as bigint).toString() : "0",
    heldKobo: wallet ? (wallet.heldKobo as bigint).toString() : "0",
    currency: "NGN",
  });
}
