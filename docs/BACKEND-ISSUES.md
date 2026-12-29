# Backend Issues Blocking Frontend Verification

> Raised by frontend (Quan) on Dec 27, 2026. Workflow: describe → backend fixes →
> Quan says "recheck" → frontend verifies live and removes the item.
> Do not remove an item without a live re-test.

## ✅ ALL CLEAR — Dec 28, 2026 recheck

Every item below was verified fixed and removed:

1. **`user.emailVerified` timestamp → boolean** — FIXED. Verified live:
   sign-up 200 (with `emailVerified: false` in the response), sign-in gate
   (`EMAIL_NOT_VERIFIED` 403 before verification), verify-email 200,
   sign-in 200 + session, get-session, sign-out, duplicate sign-up returns the
   anti-enumeration synthetic 200 (correct for `requireEmailVerification: true`).
   Full password-reset loop also verified via `scripts/probe-reset.ts`
   (request → token → reset → sign in with new password).
2. **`force-dynamic` removal from API routes** — acknowledged; build green.
3. **`middleware.ts` → `proxy.ts`** — FIXED (proxy.ts in place, middleware.ts
   deleted; deprecation warning gone).

## 2. ⚠️ OPEN (CONFIG) — `BACHS_SECRET_KEY` is empty in `.env.local`

**Severity:** BLOCKER for the live deposit flow only (everything else verified).

**Evidence (Dec 29 integration test):** `POST /api/deposits/create` with a valid
verified session → 500; dev log: `[Deposit Create] Error: Error: BACHS_SECRET_KEY
is not set`. The variable exists in `.env.local` but its value is empty.

**Expected fix (backend/owner):** populate the Bachs **sandbox** secret
(`sk_sandbox_...` per docs §5) via Doppler/`.env.local`, then restart `next dev`
(Next loads env at boot). After that, deposit creation should return
`{ depositId, checkoutUrl, expiresAt }` end-to-end.

**Recheck steps (frontend):** sign up → verify → sign in → POST deposit create →
expect 200 + checkoutUrl; then clean up the test deposit row.

---

## 3. ⚠️ OPEN (GAP) — `GET /api/deposits/:id` missing (success-page polling)

`GET /api/deposits` (history, `?limit=`) and `POST /api/deposits/create` are
live and shape-matched by the frontend. The single-deposit status endpoint the
`/deposit/success` page polls does not exist → the page 404-falls-back to its
honest "awaiting confirmation" mock. Add `GET /api/deposits/:id` (auth +
ownership check) to make the success page live.

---

## 4. ⚠️ OPEN (GAP) — no catalog endpoints (`GET /api/services`, `GET /api/smm/services`)

`POST /api/orders` (`{serviceKey, country?, quantity?}`) and
`POST /api/smm-orders` are live, but there is no endpoint to discover
serviceKeys, countries, min/max quantities, or prices — so the *purchase*
flows can't be built yet. Order/SMM **history** (`GET /api/orders`,
`GET /api/smm-orders`) is fully buildable now. Add the catalog routes (docs
§4 lists them as PENDING in `docs/10` §9) when ready.

---

## 5. ⚠️ OPEN (GAP, non-blocking) — no PATCH endpoint for pricing tiers

**Severity:** MEDIUM for Overwatch Phase 6 completeness — docs/10 §7 lists
"standard/premium tier controls for flat_fee_kobo/markup_bps/rounding_step_kobo"
and per-service overrides, but `PATCH /api/overwatch/fx` only accepts
`spread_bps` / `manual_override_micro_ngn` / `base_rate_micro_ngn`. There is no
route to edit `pricing_rules` rows.

**Frontend action taken (Dec 29):** the Overwatch FX page displays pricing tiers
read-only with a "Tier editing API not exposed yet" note, so nothing is blocked.

**Expected fix (backend):** add e.g. `GET/PATCH /api/overwatch/pricing`
(list + update `flat_fee_kobo` / `markup_bps` / `rounding_step_kobo` /
`fixed_override_kobo` / `is_active` per tier or per-service override), gated by
`requireOverwatch`.

---

## Notes discovered during recheck (frontend action taken, no backend change needed)

- **Email links route through Better Auth's API, not the site pages.**
  `ctx.context.baseURL` includes the `/api/auth` base path, so verification and
  reset emails link to `<origin>/api/auth/verify-email?token=…&callbackURL=…`
  and `<origin>/api/auth/reset-password/<token>?callbackURL=…`. Those API routes
  validate, then redirect the browser to the site page with `?token=` /
  `?error=` appended. Frontend updated to match:
  - sign-up now sends `callbackURL=<origin>/verify-email?verified=1`
  - forgot-password now sends `redirectTo=<origin>/reset-password`
  - `/reset-password` is now a query-param page (the old `[token]` path route
    was never reachable from the email link and has been removed)
  - `/verify-email` handles `?verified=1`, `?error=<code>`, and direct `?token=`
- **Verification tokens are stateless JWTs** (signed with `BETTER_AUTH_SECRET`) —
  they are NOT rows in the `verification` table (only password-reset tokens are).
  Dev helper: `scripts/mint-verify-token.ts <email>` mints a valid token for
  testing without email delivery.
- **Stale dev-server module state:** a long-running `next dev` can serve an old
  `lib/auth.ts` (observed: `RESET_PASSWORD_DISABLED` while the file on disk had
  the hook and a standalone instance worked). Restart `next dev` after backend
  edits to `lib/auth.ts` / `packages/db` before retesting.