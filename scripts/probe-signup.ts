/**
 * Standalone probe for BACKEND-ISSUES.md #1 recheck.
 * Reproduces the sign-up DB path outside the dev server to capture full stack
 * traces. Run: npx tsx scripts/probe-signup.ts
 * Cleans up any rows it creates.
 */
import { db, schema } from "@allotp/db";
import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins/admin";
import { twoFactor } from "better-auth/plugins/two-factor";
import { drizzleAdapter } from "better-auth/adapters/drizzle";

const email = `probe-${Date.now()}@allotp.test`;

async function main() {
  // 1. Raw drizzle insert (baseline: does the table/schema/driver work at all?)
  try {
    await db
      .insert(schema.user)
      .values({
        id: crypto.randomUUID(),
        email: `raw-${Date.now()}@allotp.test`,
        name: "raw",
        emailVerified: false,
      });
    console.log("[1] raw drizzle insert: OK");
  } catch (e) {
    console.log("[1] raw drizzle insert: FAILED");
    console.error(e);
  }

  // 2. better-auth instance mirroring lib/auth.ts (minus captcha — isolating DB path)
  const auth = betterAuth({
    baseURL: "http://localhost:3000",
    secret: "probe-secret-probe-secret-probe-secret-32",
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        twoFactor: schema.twoFactor,
        twoFactorBackupCodes: schema.twoFactorBackupCodes,
      },
    }),
    emailAndPassword: { enabled: true, requireEmailVerification: true },
    emailVerification: {
      sendOnSignUp: true,
      sendVerificationEmail: async () => {},
    },
    plugins: [admin({ defaultRole: "user" }), twoFactor({ issuer: "AllOTP" })],
    logger: { level: "error" },
  });

  try {
    const res = await auth.api.signUpEmail({
      body: { email, password: "TestPass123!", name: "Probe" },
    });
    console.log("[2] better-auth signUpEmail: OK", {
      id: (res as { user?: { id?: string } })?.user?.id,
    });
  } catch (e) {
    console.log("[2] better-auth signUpEmail: FAILED");
    console.error(e);
  }

  // cleanup (child rows first — FK order)
  const { sql, like } = await import("drizzle-orm");
  await db.execute(sql`DELETE FROM account WHERE "userId" IN (SELECT id FROM "user" WHERE email LIKE '%@allotp.test')`);
  await db.execute(sql`DELETE FROM session WHERE "userId" IN (SELECT id FROM "user" WHERE email LIKE '%@allotp.test')`);
  await db.execute(sql`DELETE FROM verification WHERE "userId" IN (SELECT id FROM "user" WHERE email LIKE '%@allotp.test')`);
  await db.delete(schema.user).where(like(schema.user.email, "%@allotp.test"));
  await db.$client.end();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});