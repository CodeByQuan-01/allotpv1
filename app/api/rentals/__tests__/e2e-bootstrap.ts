/**
 * E2E fixture bootstrap: creates quan@allotp.local via better-auth (signed
 * session cookie — 1.7.x rejects hand-inserted tokens), verifies email,
 * funds the wallet with a matching deposit ledger entry, and writes
 * /tmp/test-session-cookie.txt for curl-based verification.
 *
 * Run: pnpm exec tsx app/api/rentals/__tests__/e2e-bootstrap.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

for (const line of readFileSync("/Users/codebyquan/allotp-v1/.env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
}
process.env.DATABASE_URL =
  process.env.DATABASE_URL ?? "postgres://allotp:allotp@localhost:5433/allotp";

const USER_EMAIL = "quan@allotp.local";
const USER_PASSWORD = "RentalE2e!2026Pass";
const WALLET_ID = "aaaaaaaa-0000-4000-8000-000000000001";
const DEPOSIT_LEDGER_ID = "bbbbbbbb-0000-4000-8000-000000000001";
const INITIAL_KOBO = 50_000_000;

function psql(sql: string): string {
  return execFileSync(
    "docker", ["exec", "-i", "allotp-v1-db-1", "psql", "-U", "allotp", "-d", "allotp", "-tAc", sql],
    { encoding: "utf8" },
  ).trim();
}

async function main(): Promise<void> {
  const { auth } = await import("@/lib/auth");

  // Clean any previous fixture for this user.
  psql(`DELETE FROM rental_messages WHERE rental_id IN (SELECT id FROM rentals WHERE user_id IN (SELECT id FROM "user" WHERE email='${USER_EMAIL}'))`);
  psql(`DELETE FROM ledger_entries WHERE reference_id IN (SELECT id::text FROM rentals WHERE user_id IN (SELECT id FROM "user" WHERE email='${USER_EMAIL}'))`);
  psql(`DELETE FROM rentals WHERE user_id IN (SELECT id FROM "user" WHERE email='${USER_EMAIL}')`);
  psql(`DELETE FROM ledger_entries WHERE wallet_id IN (SELECT id FROM wallets WHERE user_id IN (SELECT id FROM "user" WHERE email='${USER_EMAIL}'))`);
  psql(`DELETE FROM wallets WHERE user_id IN (SELECT id FROM "user" WHERE email='${USER_EMAIL}')`);
  psql(`DELETE FROM session WHERE "userId" IN (SELECT id FROM "user" WHERE email='${USER_EMAIL}')`);
  psql(`DELETE FROM account WHERE "userId" IN (SELECT id FROM "user" WHERE email='${USER_EMAIL}')`);
  psql(`DELETE FROM "user" WHERE email='${USER_EMAIL}'`);

  try {
    await auth.api.signUpEmail({ body: { email: USER_EMAIL, password: USER_PASSWORD, name: "Quan E2E" } } as any);
  } catch (e) {
    console.log("sign-up:", e instanceof Error ? e.message : e);
  }
  psql(`UPDATE "user" SET "emailVerified" = TRUE WHERE email='${USER_EMAIL}'`);
  const userId = psql(`SELECT id FROM "user" WHERE email='${USER_EMAIL}'`);

  psql(`INSERT INTO wallets (id, user_id, available_kobo, held_kobo) VALUES ('${WALLET_ID}', '${userId}', ${INITIAL_KOBO}, 0)`);
  psql(`INSERT INTO ledger_entries (id, wallet_id, type, amount_kobo, reference_id, reference_type) VALUES ('${DEPOSIT_LEDGER_ID}', '${WALLET_ID}', 'deposit', ${INITIAL_KOBO}, 'e2e-fixture', 'deposit')`);

  const signIn = (await auth.api.signInEmail({
    body: { email: USER_EMAIL, password: USER_PASSWORD },
    returnHeaders: true,
  } as any)) as any;
  const setCookie: string | null = signIn?.headers?.get?.("set-cookie") ?? null;
  const cookieValue = (setCookie ?? "").split(";")[0].replace(/^better-auth\.session_token=/, "");
  if (!cookieValue) throw new Error("no session cookie from sign-in");
  writeFileSync("/tmp/test-session-cookie.txt", `better-auth.session_token=${cookieValue}\n`);

  console.log(`BOOTSTRAP OK user=${userId} cookie written to /tmp/test-session-cookie.txt`);
}

main().catch((e) => {
  console.error("BOOTSTRAP FAILED:", e);
  process.exit(1);
});