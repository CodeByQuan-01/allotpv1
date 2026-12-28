/**
 * Dev-only helper: mints a valid email-verification JWT for a test user,
 * mirroring better-auth's createEmailVerificationToken (HS256 over
 * { email, updateTo, userId } with BETTER_AUTH_SECRET).
 *
 * Usage: BETTER_AUTH_SECRET=... npx tsx scripts/mint-verify-token.ts <email>
 * Prints the token to stdout. Used to test /verify-email without email
 * delivery (dev hooks only console.log the URL).
 */
import { signJWT } from "better-auth/crypto";
import { sql } from "drizzle-orm";
import { db } from "@allotp/db";

async function main() {
  const email = process.argv[2];
  if (!email) throw new Error("usage: mint-verify-token.ts <email>");
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET not set");

  const res = await db.execute(
    sql`SELECT id FROM "user" WHERE email = ${email.toLowerCase()}`,
  );
  // drizzle-orm/node-postgres returns the pg result ({ rows, rowCount, ... })
  const rows = Array.isArray(res)
    ? res
    : ((res as unknown as { rows?: Array<{ id: string }> }).rows ?? []);
  const userId = rows[0]?.id;
  if (!userId) throw new Error(`no user found for ${email}`);

  const token = await signJWT(
    { email: email.toLowerCase(), updateTo: undefined, userId },
    secret,
    3600,
  );
  console.log(token);
  await db.$client.end();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});