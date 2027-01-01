/**
 * Phase 4b rentals — in-process E2E harness.
 *
 * Bootstraps a REAL better-auth session for quan@allotp.local (1.7.x requires
 * SIGNED session cookies — hand-inserted DB tokens are rejected), funds the
 * wallet, then invokes the real route handlers against the dev DB + SMSPool
 * mock. Verifies the full contract:
 *   catalog → purchase → idempotent replay → list → detail → messages →
 *   cancel (happy path) + SMS webhook path (store + OTP extract + dedupe +
 *   eligibility gate) + extend path + ownership checks.
 *
 * Run: pnpm exec tsx app/api/rentals/__tests__/e2e-harness.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

// --- Load .env.local into process.env BEFORE any module import -----------
for (const line of readFileSync("/Users/codebyquan/allotp-v1/.env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
}
process.env.PROVIDER_MODE_SMSPOOL = "mock";
process.env.SMSPOOL_MOCK_URL = "http://localhost:9103";
process.env.DATABASE_URL =
  process.env.DATABASE_URL ?? "postgres://allotp:allotp@localhost:5433/allotp";

const BASE = "http://localhost:3000";
const USER_EMAIL = "quan@allotp.local";
const USER_PASSWORD = "RentalE2e!2026Pass";
const WALLET_ID = "aaaaaaaa-0000-4000-8000-000000000001";
const DEPOSIT_LEDGER_ID = "bbbbbbbb-0000-4000-8000-000000000001";
const INITIAL_KOBO = 50_000_000; // ₦500,000

let failures = 0;
function check(name: string, cond: boolean, detail?: unknown): void {
  if (cond) {
    console.log(`PASS  ${name}`);
  } else {
    failures++;
    console.log(`FAIL  ${name}`, detail !== undefined ? JSON.stringify(detail).slice(0, 400) : "");
  }
}

function psql(sql: string): string {
  return execFileSync(
    "docker", ["exec", "-i", "allotp-v1-db-1", "psql", "-U", "allotp", "-d", "allotp", "-tAc", sql],
    { encoding: "utf8" },
  ).trim();
}

async function main(): Promise<void> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const { auth } = await import("@/lib/auth");

  // ------------------------------------------------------------------
  // 0. Bootstrap: clean any previous fixture, sign up quan@allotp.local,
  //    verify email, fund wallet (with matching deposit ledger entry),
  //    sign in → SIGNED session cookie.
  // ------------------------------------------------------------------
  psql(`DELETE FROM rental_messages WHERE rental_id IN (SELECT id FROM rentals WHERE user_id = 'rentals-e2e-user')`);
  psql(`DELETE FROM rentals WHERE user_id = 'rentals-e2e-user'`);
  psql(`DELETE FROM ledger_entries WHERE wallet_id = '${WALLET_ID}'`);
  psql(`DELETE FROM wallets WHERE id = '${WALLET_ID}'`);
  psql(`DELETE FROM session WHERE "userId" IN (SELECT id FROM "user" WHERE email = '${USER_EMAIL}' OR id = 'rentals-e2e-user')`);
  psql(`DELETE FROM account WHERE "userId" IN (SELECT id FROM "user" WHERE email = '${USER_EMAIL}' OR id = 'rentals-e2e-user')`);
  psql(`DELETE FROM "user" WHERE email = '${USER_EMAIL}' OR id = 'rentals-e2e-user'`);

  try {
    await auth.api.signUpEmail({
      body: { email: USER_EMAIL, password: USER_PASSWORD, name: "Quan E2E" },
    } as any);
    console.log("signed up", USER_EMAIL);
  } catch (e) {
    console.log("sign-up (may already exist):", e instanceof Error ? e.message : e);
  }
  psql(`UPDATE "user" SET "emailVerified" = TRUE WHERE email = '${USER_EMAIL}'`);

  const userId = psql(`SELECT id FROM "user" WHERE email = '${USER_EMAIL}'`);
  check("user exists", !!userId, userId);

  psql(`INSERT INTO wallets (id, user_id, available_kobo, held_kobo) VALUES ('${WALLET_ID}', '${userId}', ${INITIAL_KOBO}, 0)`);
  psql(`INSERT INTO ledger_entries (id, wallet_id, type, amount_kobo, reference_id, reference_type) VALUES ('${DEPOSIT_LEDGER_ID}', '${WALLET_ID}', 'deposit', ${INITIAL_KOBO}, 'e2e-fixture', 'deposit')`);

  const signIn = (await auth.api.signInEmail({
    body: { email: USER_EMAIL, password: USER_PASSWORD },
    returnHeaders: true,
  } as any)) as any;
  const setCookie: string | null = signIn?.headers?.get?.("set-cookie") ?? null;
  check("sign-in issued session cookie", !!setCookie);
  const cookieValue = (setCookie ?? "")
    .split(";")[0]
    .replace(/^better-auth\.session_token=/, "");
  check("cookie value present", cookieValue.length > 0);
  // Persist for curl-based verification against :3000.
  writeFileSync("/tmp/test-session-cookie.txt", `better-auth.session_token=${cookieValue}\n`);

  const COOKIE = `better-auth.session_token=${cookieValue}`;

  // ------------------------------------------------------------------
  // Route handlers
  // ------------------------------------------------------------------
  const { NextRequest } = await import("next/server");
  const catalogMod = await import("@/app/api/rentals/catalog/route");
  const rentalsMod = await import("@/app/api/rentals/route");
  const detailMod = await import("@/app/api/rentals/[id]/route");
  const messagesMod = await import("@/app/api/rentals/[id]/messages/route");
  const extendMod = await import("@/app/api/rentals/[id]/extend/route");
  const cancelMod = await import("@/app/api/rentals/[id]/cancel/route");
  const webhookMod = await import("@/app/api/webhooks/smspool/route");

  async function call(
    name: string,
    handler: (req: any, ctx?: any) => Promise<Response>,
    method: string,
    path: string,
    opts: { body?: unknown; headers?: Record<string, string>; params?: Record<string, string> } = {},
  ): Promise<{ status: number; body: any }> {
    const headers: Record<string, string> = { Cookie: COOKIE, ...(opts.headers ?? {}) };
    let bodyStr: string | undefined;
    if (opts.body !== undefined) {
      bodyStr = JSON.stringify(opts.body);
      headers["Content-Type"] = "application/json";
    }
    const req = new NextRequest(`${BASE}${path}`, {
      method,
      headers,
      ...(bodyStr !== undefined ? { body: bodyStr } : {}),
    } as any);
    const ctx = opts.params ? { params: Promise.resolve(opts.params) } : undefined;
    const res = await handler(req, ctx);
    const text = await res.text();
    let body: any;
    try {
      body = JSON.parse(text);
    } catch {
      body = text.slice(0, 300);
    }
    console.log(`---- ${name}: ${res.status} ${JSON.stringify(body).slice(0, 320)}`);
    return { status: res.status, body };
  }

  // 1. Auth sanity
  const walletMod = await import("@/app/api/wallet/route");
  const wallet = await call("wallet (auth sanity)", walletMod.GET, "GET", "/api/wallet");
  check("session auth works", wallet.status === 200, wallet);
  check("wallet funded", wallet.body?.availableKobo === String(INITIAL_KOBO), wallet.body);

  // 2. Catalog
  const catalog = await call("catalog", catalogMod.GET, "GET", "/api/rentals/catalog");
  check("catalog 200", catalog.status === 200);
  const products = catalog.body?.products ?? [];
  check("catalog has products", products.length >= 3, products.length);
  const p101 = products.find((p: any) => p.id === "101");
  check("product 101 present", !!p101);
  const opt1 = p101?.durationOptions?.find((o: any) => o.days === 1);
  check("1-day option priced in kobo", !!opt1 && /^\d+$/.test(opt1.priceKobo ?? ""), opt1);
  check("catalog anonymized (no provider/landed/rule fields)",
    !JSON.stringify(catalog.body).includes("smspool") &&
    !JSON.stringify(catalog.body).includes("landedCost") &&
    !JSON.stringify(catalog.body).includes("pricingTier"));

  // 3. Purchase A (happy path → will cancel)
  const keyA = `e2e-rentals-a-${Date.now()}`;
  const purchaseA = await call("purchase A", rentalsMod.POST, "POST", "/api/rentals", {
    body: { productId: "101", days: 1 },
    headers: { "Idempotency-Key": keyA },
  });
  check("purchase A 200 active", purchaseA.status === 200 && purchaseA.body?.status === "active", purchaseA);
  const rentalA: string = purchaseA.body?.rentalId;
  check("chargedKobo is integer string", /^\d+$/.test(purchaseA.body?.chargedKobo ?? ""), purchaseA.body);

  // 4. Idempotent replay
  const replayA = await call("purchase A replay", rentalsMod.POST, "POST", "/api/rentals", {
    body: { productId: "101", days: 1 },
    headers: { "Idempotency-Key": keyA },
  });
  check("replay 200 replayed=true", replayA.status === 200 && replayA.body?.replayed === true, replayA);
  check("replay returns same rental", replayA.body?.rental?.id === rentalA);

  // 5. List
  const list = await call("list", rentalsMod.GET, "GET", "/api/rentals?limit=10");
  check("list 200 contains rental A", list.status === 200 && (list.body?.rentals ?? []).some((r: any) => r.id === rentalA));

  // 6. Detail (cancel-eligible: zero SMS, within window, refundable product)
  const detailA = await call("detail A", detailMod.GET, "GET", `/api/rentals/${rentalA}`, { params: { id: rentalA } });
  check("detail 200", detailA.status === 200);
  check("detail canCancel=true", detailA.body?.rental?.canCancel === true, detailA.body?.rental);
  check("detail has phoneNumber", !!detailA.body?.rental?.phoneNumber);
  check("detail anonymized (no rental code/provider)",
    !JSON.stringify(detailA.body).includes("upstreamOrderId") &&
    !JSON.stringify(detailA.body).includes("smspool"));

  // 7. Messages (empty)
  const msgsA = await call("messages A (empty)", messagesMod.GET, "GET", `/api/rentals/${rentalA}/messages`, { params: { id: rentalA } });
  check("messages 200 empty", msgsA.status === 200 && msgsA.body?.count === 0);

  // 8. Ledger mid-state: hold → capture (purchase A captured; B/C pending below)
  const walletMid = psql(`SELECT available_kobo || '|' || held_kobo FROM wallets WHERE id = '${WALLET_ID}'`);
  console.log("wallet mid (available|held):", walletMid);

  // 9. Cancel happy path (upstream refund FIRST, then atomic local credit)
  const cancelA = await call("cancel A", cancelMod.POST, "POST", `/api/rentals/${rentalA}/cancel`, { params: { id: rentalA } });
  check("cancel 200 refunded", cancelA.status === 200 && cancelA.body?.rental?.status === "refunded", cancelA);
  check("cancel refundedKobo == chargedKobo",
    cancelA.body?.refundedKobo === purchaseA.body?.chargedKobo,
    { refunded: cancelA.body?.refundedKobo, charged: purchaseA.body?.chargedKobo });

  // 9b. Double cancel → 409 (terminal state)
  const cancelAgain = await call("cancel A again", cancelMod.POST, "POST", `/api/rentals/${rentalA}/cancel`, { params: { id: rentalA } });
  check("second cancel 409", cancelAgain.status === 409, cancelAgain);

  // 10. Purchase B (SMS webhook path + eligibility gate)
  const keyB = `e2e-rentals-b-${Date.now()}`;
  const purchaseB = await call("purchase B", rentalsMod.POST, "POST", "/api/rentals", {
    body: { productId: "101", days: 1 },
    headers: { "Idempotency-Key": keyB },
  });
  check("purchase B 200 active", purchaseB.status === 200 && purchaseB.body?.status === "active", purchaseB);
  const rentalB: string = purchaseB.body?.rentalId;

  // rental_code is anonymized from the API — read from DB for the mock emit.
  const rentalCodeB = psql(`SELECT upstream_order_id FROM rentals WHERE id = '${rentalB}'`);
  check("rental B provisioned upstream", /^RNT\d+$/.test(rentalCodeB), rentalCodeB);

  // 11. Emit an SMS via the mock control endpoint → webhook payload
  const emitRes = await fetch("http://localhost:9103/__mock/emit_rental_sms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rentalCode: rentalCodeB }),
  });
  const emit = (await emitRes.json()) as { ok: boolean; webhook: Record<string, unknown> };
  check("mock emitted SMS", emit.ok === true);

  // 12. Webhook delivery (dev: SMSPOOL_WEBHOOK_SECRET unset → verification skipped, logged)
  const wh1 = await call("webhook rental.sms", webhookMod.POST, "POST", "/api/webhooks/smspool", {
    body: emit.webhook,
    headers: { "X-SMSPool-Event-Id": String(emit.webhook.event_id) },
  });
  check("webhook 200 received", wh1.status === 200 && wh1.body?.received === true, wh1);

  // 12b. Duplicate delivery → dedupe 200, no side effects
  const wh2 = await call("webhook duplicate", webhookMod.POST, "POST", "/api/webhooks/smspool", {
    body: emit.webhook,
    headers: { "X-SMSPool-Event-Id": String(emit.webhook.event_id) },
  });
  check("duplicate webhook 200 duplicate=true", wh2.status === 200 && wh2.body?.duplicate === true, wh2);

  // 12c. Missing event id on rental.* → 400 (fail closed)
  const wh3 = await call("webhook no event id", webhookMod.POST, "POST", "/api/webhooks/smspool", {
    body: emit.webhook,
  });
  check("rental event without id → 400", wh3.status === 400, wh3);

  // 13. Message stored with locally-extracted OTP
  const msgsB = await call("messages B", messagesMod.GET, "GET", `/api/rentals/${rentalB}/messages`, { params: { id: rentalB } });
  check("message stored exactly once", msgsB.status === 200 && msgsB.body?.count === 1, msgsB);
  check("OTP extracted (654321)", msgsB.body?.messages?.[0]?.otpCode === "654321", msgsB.body?.messages?.[0]);

  // 14. Cancel with SMS received → 409 sms_already_received
  const cancelB = await call("cancel B (SMS received)", cancelMod.POST, "POST", `/api/rentals/${rentalB}/cancel`, { params: { id: rentalB } });
  check("cancel blocked 409 sms_already_received", cancelB.status === 409 && cancelB.body?.reason === "sms_already_received", cancelB);

  // 15. Extend gate: product 101 is non-extendable → 409
  const extendBad = await call("extend non-extendable", extendMod.POST, "POST", `/api/rentals/${rentalB}/extend`, {
    params: { id: rentalB },
    body: { days: 7 },
  });
  check("extend rejected 409", extendBad.status === 409, extendBad);

  // 16. Extend happy path on an extendable product (102, multi-service, type 1)
  const keyC = `e2e-rentals-c-${Date.now()}`;
  const purchaseC = await call("purchase C (extendable)", rentalsMod.POST, "POST", "/api/rentals", {
    body: { productId: "102", days: 1, serviceId: "950" },
    headers: { "Idempotency-Key": keyC },
  });
  check("purchase C 200 active", purchaseC.status === 200 && purchaseC.body?.status === "active", purchaseC);
  const rentalC: string = purchaseC.body?.rentalId;
  const chargedC0 = purchaseC.body?.chargedKobo;

  const detailC = await call("detail C", detailMod.GET, "GET", `/api/rentals/${rentalC}`, { params: { id: rentalC } });
  check("detail C canExtend=true", detailC.body?.rental?.canExtend === true, detailC.body?.rental);

  const extendC = await call("extend C +7d", extendMod.POST, "POST", `/api/rentals/${rentalC}/extend`, {
    params: { id: rentalC },
    body: { days: 7 },
  });
  check("extend 200", extendC.status === 200, extendC);
  check("extension applied (7 days, charged)",
    extendC.body?.rental?.extensionChargedKobo !== "0" && extendC.body?.rental?.extendedDays === 7,
    extendC.body?.rental);
  check("total charged = purchase + extension",
    BigInt(extendC.body?.rental?.chargedKobo ?? "0") ===
      BigInt(chargedC0) + BigInt(extendC.body?.rental?.extensionChargedKobo ?? "0"),
    { c0: chargedC0, ext: extendC.body?.rental?.extensionChargedKobo, total: extendC.body?.rental?.chargedKobo });

  // 17. Ownership: bad session → 401 (other users' rentals would 404)
  const reqBad = new NextRequest(`${BASE}/api/rentals/${rentalC}`, {
    method: "GET",
    headers: { Cookie: "better-auth.session_token=invalid" },
  } as any);
  const resBad = await detailMod.GET(reqBad, { params: Promise.resolve({ id: rentalC }) });
  check("bad session → 401", resBad.status === 401, resBad.status);

  // 18. Final wallet state + ledger invariant
  const walletFinal = psql(`SELECT available_kobo || '|' || held_kobo FROM wallets WHERE id = '${WALLET_ID}'`);
  const [availStr, heldStr] = walletFinal.split("|");
  const ledgerSum = psql(`SELECT COALESCE(SUM(amount_kobo),0) FROM ledger_entries WHERE wallet_id = '${WALLET_ID}'`);
  console.log(`final wallet available|held: ${walletFinal}, ledger sum (raw): ${ledgerSum}`);

  const entryTypes = psql(`SELECT type || ':' || amount_kobo || COALESCE(':' || reason_code,'') FROM ledger_entries WHERE wallet_id = '${WALLET_ID}' ORDER BY created_at`);
  console.log("ledger entries:", entryTypes.replace(/\n/g, "  "));

  // Flow-based wallet invariant (holds/releases are net-zero on avail+held):
  //   available + held == deposits + refunds − captures
  const invariant = psql(`
    WITH s AS (
      SELECT
        COALESCE(SUM(amount_kobo) FILTER (WHERE type='deposit'),0) AS dep,
        COALESCE(SUM(amount_kobo) FILTER (WHERE type='capture'),0) AS cap,
        COALESCE(SUM(amount_kobo) FILTER (WHERE type='refund'),0) AS ref,
        COALESCE(SUM(amount_kobo) FILTER (WHERE type='hold'),0) AS hold,
        COALESCE(SUM(amount_kobo) FILTER (WHERE type='release'),0) AS rel
      FROM ledger_entries WHERE wallet_id='${WALLET_ID}'
    )
    SELECT (SELECT available_kobo FROM wallets WHERE id='${WALLET_ID}') AS avail,
           (SELECT held_kobo FROM wallets WHERE id='${WALLET_ID}') AS held,
           s.dep + s.ref - s.cap AS expected_avail_plus_held,
           s.hold AS holds_placed, s.rel AS releases
    FROM s`);
  console.log("invariant (avail|held|expected_avail_plus_held|holds|releases):", invariant);
  const [availF, heldF, expectedF] = invariant.split("|");
  check(
    "wallet invariant: available+held == deposits+refunds−captures",
    BigInt(availF) + BigInt(heldF) === BigInt(expectedF),
    { availF, heldF, expectedF },
  );
  check("no stranded holds (held == 0 after captures)", heldF === "0", heldF);

  console.log(`\n${failures === 0 ? "ALL CHECKS PASSED" : `${failures} CHECK(S) FAILED`}`);
  console.log(`RENTAL_A=${rentalA}`);
  console.log(`RENTAL_B=${rentalB}`);
  console.log(`RENTAL_C=${rentalC}`);
  console.log(`COOKIE_FILE=/tmp/test-session-cookie.txt`);

  await pool.end();
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("HARNESS ERROR:", e);
  process.exit(2);
});