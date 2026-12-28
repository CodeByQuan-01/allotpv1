/**
 * Standalone probe for the password-reset flow using the REAL lib/auth.ts
 * config (bypasses any stale dev-server module state).
 * Usage: set -a; source .env.local; set +a; npx tsx scripts/probe-reset.ts <email>
 * Creates the user if missing, requests a reset, reads the token from the
 * verification table, resets the password, then cleans up.
 */
import { sql } from "drizzle-orm";
import { db } from "@allotp/db";
import { auth } from "../lib/auth";

async function main() {
  const email = process.argv[2];
  if (!email) throw new Error("usage: probe-reset.ts <email>");

  // 1. Ensure a verified test user exists with a known password.
  const oldPass = "TestPass123!";
  const newPass = "NewPass456!";
  const existing = await db.execute(
    sql`SELECT id FROM "user" WHERE email = ${email}`,
  );
  const rows = Array.isArray(existing)
    ? existing
    : ((existing as unknown as { rows?: Array<{ id: string }> }).rows ?? []);
  if (rows.length === 0) {
    await auth.api.signUpEmail({
      body: { email, password: oldPass, name: "Probe Reset" },
    });
    // mark verified directly (bypass email delivery)
    await db.execute(
      sql`UPDATE "user" SET "emailVerified" = true WHERE email = ${email}`,
    );
  }

  // 2. Request password reset (captcha plugin is NOT in this standalone
  //    instance's request path? — it IS in lib/auth.ts plugins; pass a token
  //    header via fetchOptions equivalent: auth.api accepts headers).
  const resetRes = await auth.api.requestPasswordReset({
    body: { email },
    headers: new Headers({ "x-captcha-response": "dev-test-token" }),
  });
  console.log("[1] requestPasswordReset:", JSON.stringify(resetRes));

  // 3. Read the reset token from the verification table.
  const vres = await db.execute(sql`
    SELECT replace(identifier, 'reset-password:', '') AS token
    FROM verification
    WHERE identifier LIKE 'reset-password:%'
      AND value IN (SELECT id FROM "user" WHERE email = ${email})
    ORDER BY "createdAt" DESC LIMIT 1
  `);
  const vrows = Array.isArray(vres)
    ? vres
    : ((vres as unknown as { rows?: Array<{ token: string }> }).rows ?? []);
  const token = vrows[0]?.token;
  console.log("[2] reset token:", token ? `${token.slice(0, 12)}...` : "NONE");
  if (!token) throw new Error("no reset token created");

  // 4. Reset the password.
  const reset = await auth.api.resetPassword({
    body: { newPassword: newPass, token },
  });
  console.log("[3] resetPassword:", JSON.stringify(reset));

  // 5. Sign in with the new password.
  const signIn = await auth.api.signInEmail({
    body: { email, password: newPass },
    headers: new Headers({ "x-captcha-response": "dev-test-token" }),
  });
  console.log("[4] signIn with NEW password:", signIn ? "OK" : "FAILED");

  // 6. Cleanup.
  await db.execute(sql`DELETE FROM account WHERE "userId" IN (SELECT id FROM "user" WHERE email = ${email})`);
  await db.execute(sql`DELETE FROM session WHERE "userId" IN (SELECT id FROM "user" WHERE email = ${email})`);
  await db.execute(sql`DELETE FROM verification WHERE "userId" IN (SELECT id FROM "user" WHERE email = ${email})`);
  await db.execute(sql`DELETE FROM "user" WHERE email = ${email}`);
  console.log("[5] cleanup done");

  await db.$client.end();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});