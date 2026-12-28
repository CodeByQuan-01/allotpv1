# Backend Issues Blocking Frontend Verification

> Raised by frontend (Quan) on Dec 27, 2026. Workflow: describe → backend fixes →
> Quan says "recheck" → frontend verifies live and removes the item.
> Do not remove an item without a live re-test.
>
> Resolved and removed on Dec 27 recheck: admin-plugin schema columns
> (banned/banReason/banExpires/impersonatedBy) and the missing
> `sendResetPassword` hook (verified live: request-password-reset → 200).

---

## 1. ❌ OPEN (BLOCKER) — `user.emailVerified` is timestamp, better-auth expects boolean

Every sign-up fails with 422 `FAILED_TO_CREATE_USER`.

**Evidence:**
- better-auth 1.7.32 canonical schema
  (`node_modules/@better-auth/core/dist/db/schema/user.mjs`):
  `emailVerified: z.boolean().default(false)` — a **boolean**.
- The sign-up route passes `emailVerified: false` into the DB insert.
- `packages/db/src/schema.ts` declares
  `emailVerified: timestamp("emailVerified", { mode: "date" })` and the Postgres
  column is `timestamp with time zone`.
- Drizzle's date-mode mapper then calls `false.toISOString()` →
  `TypeError: value.toISOString is not a function` → 422.
- Reproduced standalone with `scripts/probe-signup.ts` (raw drizzle insert AND
  better-auth `signUpEmail` both fail identically).

**Expected fix (backend):**
1. `packages/db/src/schema.ts`: change to
   `emailVerified: boolean("emailVerified").default(false).notNull()`
   (or nullable boolean to match `z.boolean().default(false)`).
2. Migration: `ALTER TABLE "user" ALTER COLUMN "emailVerified" DROP DEFAULT,
   ALTER COLUMN "emailVerified" TYPE boolean USING (false);` — safe: the table
   only holds seeded test rows (`user-double-spend-1@test.com`, emailVerified
   currently NULL).
3. All other auth tables (session/account/verification/twoFactor) were checked
   against the canonical schema and match — no other type mismatches found.

**Recheck steps (frontend):** `npx tsx scripts/probe-signup.ts` both steps OK;
then live: sign-up 200 → verification token in `verification` table →
verify-email → sign-in → session → password-reset loop.

---

## 2. ⚠️ ACK — `force-dynamic` removed from API route files (build unblock)

**Severity:** INFO — done by frontend on Dec 27 to unblock `next build`; backend
owner should be aware / confirm.

**What happened:** This project runs Next.js 16.5.3 with
`experimental.cacheComponents: true` (next.config.ts). Under Cache Components,
`export const dynamic = "force-dynamic"` is a hard build error. It was present
in 12 API route files (auth, deposits, webhooks, overwatch) and broke the
production build entirely.

**Action taken:** Removed the export from all 12 files. Per Next's migration
guide this is semantics-preserving: route handlers reading the request already
run at request time under Cache Components, so nothing is cached.

**Recheck steps (frontend):** `npm run build` succeeds and API routes still
behave (dynamically rendered, marked `ƒ` in the build output).

---

## 3. ⚠️ ACK — `middleware.ts` deprecation warning

**Severity:** LOW — warning only, not blocking.

**What happened:** Next 16.5.3 deprecates the `middleware` file convention in
favor of `proxy`. The root `middleware.ts` (Overwatch gate) logs:

```
⚠ The "middleware" file convention is deprecated. Please use "proxy" instead.
To migrate automatically, run: npx @next/codemod@canary middleware-to-proxy .
```

**Action taken:** None (backend territory). Suggest the owner run the codemod
at a convenient time.

---

## Known / already documented (not new issues)

- Email verification sends are console-logged only (Mailpit wired in compose but
  send function not connected) — already noted in `docs/10` §2 as an AI task
  before launch. Will become relevant when verifying the full sign-up → verify
  → sign-in loop by email; until then the token can be read from the `verification`
  table or the dev-server console.