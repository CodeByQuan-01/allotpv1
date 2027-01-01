# Backend Issues Blocking Frontend Verification

> Raised by frontend (Quan) on Dec 27, 2026. Workflow: describe → backend fixes →
> Quan says "recheck" → frontend verifies live and removes the item.
> Do not remove an item without a live re-test.

## ✅ RECHECK — Jan 1, 2027 (backend wave landed; frontend wired)

The backend landed the remaining HTTP routes since the Dec 29 recheck, and the
frontend is now wired to all of them. Status of the open items below:

- **#3 `GET /api/deposits/:id` — LANDED.** Route committed; returns 401 unauth
  (deployed, not 404/500). Accepts a deposit UUID **or** the Bachs `checkout_id`.
  `lib/api-client.ts#fetchDeposit` already targets it first (list fallback kept
  as a safety net) and `/deposit/success` polls it. *Authenticated E2E re-test
  pending — the shared dev DB is in use by the backend e2e worktree.*
- **#4 catalog endpoints — LANDED + VERIFIED LIVE.** `GET /api/services` and
  `GET /api/smm/services` return 200 with real curated rows + resolved prices
  (ChatGPT ₦1,800 · Google ₦1,400 · Telegram ₦900 · WhatsApp ₦1,500; SMM
  Instagram Followers ₦500 / Instagram Likes ₦190 / TikTok Followers ₦650 at min
  qty). They share `lib/catalog-otp.ts` / `lib/catalog-smm.ts` with the SSR
  storefront + landing, so there is exactly one pricing path. **Resolved.**
- **#5 pricing-tier PATCH — LANDED.** `GET/PATCH /api/overwatch/pricing` deployed
  (401 unauth). The Overwatch FX page now renders an editable tiers table
  (diff-only PATCH bodies; immutable identity fields are never sent).
  *Authenticated re-test pending.*
- **#6 orders `expiresAt` — LANDED.** `GET /api/orders` now returns `expiresAt`
  (ISO, non-null only for pending/canceling; estimate = dispatch/created + 20
  min). The `/orders` OTP tab shows an honest "Auto-refund in MM:SS" countdown
  and falls back to the elapsed timer when it is null. *Authenticated re-test
  pending.*
- **#7 SMM progress fields — LANDED.** `GET /api/smm-orders` now returns
  `serviceName`, `startCount`, `remains`, `delivered`. The `/orders` SMM tab
  shows a real determinate "Still Dropping" bar (delivered/quantity, BigInt
  math) with an indeterminate fallback for legacy rows. The
  out-of-range-quantity-still-creates-a-released-row quirk noted below may
  persist. *Authenticated re-test pending.*
- **#8 rentals — API LANDED, frontend UI pending.** `GET /api/rentals`,
  `/api/rentals/catalog`, `/api/rentals/[id]`, `/cancel`, `/extend`, `/messages`
  are deployed (401 unauth). There is no `/rentals` storefront yet (Phase 4b
  UI); the landing "Rentals" band is marked **Coming soon**. Build it against
  the contract in `docs/11-rentals-api.md` when confirmed.
- **#2 `BACHS_SECRET_KEY` — still OPEN (config).** Unchanged; the live deposit
  checkout redirect remains blocked until the secret is populated.

Housekeeping: `next build` green, `tsc --noEmit` clean, all pages 200 on
`:3000`. NOTE — the committed `app/api/services/route.ts` + `app/api/smm/services/
route.ts` import `lib/catalog-otp.ts` / `lib/catalog-smm.ts`, which were
previously untracked; this commit adds them, so the backend routes now resolve.

---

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

---

## ✅ VERIFIED LIVE — Dec 29 recheck (orders + wallet/deposits wave)

Re-tested with a fresh verified session on `localhost:3000` + seeded dev wallet:

- `GET /api/wallet` → `{"availableKobo","heldKobo","currency"}` — exact shape,
  includes `currency` (ignored by frontend types). No wallet row → zeros.
- `GET /api/deposits` → `{"deposits":[...]}` with `id, amountKobo,
  gatewayFeeKobo, status, paymentMethodType, createdAt`. Wired in
  `/deposit/history` and `/wallet`.
- `POST /api/deposits/create` → 401 unauth / 403 unverified / 400 min ₦1,000
  validation all verified earlier. Live success path still blocked by #2
  (`BACHS_SECRET_KEY` empty).
- `POST /api/orders` (`{serviceKey:"telegram"}`) → `200 {orderId, status:"pending",
  chargedKobo:"90000"}`; wallet moved `available -90000 / held +90000`; row
  appears in `GET /api/orders` with phone number, null otpCode, timestamps.
- `POST /api/smm-orders` (`{smmServiceId, link:"https://www.instagram.com/…",
  quantity:100}`) → `200 {orderId, status:"pending", chargedKobo:"50000"}`;
  wallet moved `available -50000 / held +50000`; row appears in
  `GET /api/smm-orders` (`quantity` string, `refundedKobo: null`).
- `POST /api/smm-orders` validation: `http://` → 400 "Only https:// URLs are
  allowed"; wrong host (`https://tiktok.com` for `instagram_followers`) → 400
  host mismatch; out-of-range quantity → 400 "Quantity out of range for this
  service".
- All 6 `/api/overwatch/*` routes live (gated by `requireOverwatch`).

New gaps found during this recheck are tracked below as #3–#8.

---

## 2. ⚠️ OPEN (CONFIG) — `BACHS_SECRET_KEY` is empty in `.env.local`

**Severity:** BLOCKER for the live deposit checkout redirect only (wallet,
deposits history, and orders all verified end-to-end).

**Evidence (Dec 29 integration test):** `POST /api/deposits/create` with a valid
verified session → 500; dev log: `[Deposit Create] Error: Error: BACHS_SECRET_KEY
is not set`. `.env.local` still has `BACHS_SECRET_KEY=` (empty).

**Expected fix (backend/owner):** populate the Bachs **sandbox** secret
(`sk_sandbox_...` per docs §5) via Doppler/`.env.local`, then restart `next dev`
(Next loads env at boot). After that, deposit creation should return
`{ depositId, checkoutUrl, expiresAt }` end-to-end. `BACHS_WEBHOOK_SECRET` is
also empty (needed for webhook signature verification when testing callbacks).

**Recheck steps (frontend):** sign up → verify → sign in → POST deposit create →
expect 200 + checkoutUrl; then clean up the test deposit row.

---

## 3. ⚠️ OPEN (GAP, mitigated) — `GET /api/deposits/:id` missing (success-page polling)

`GET /api/deposits` (history, `?limit=`) is live and shape-matched. There is
still no single-deposit status route (`app/api/deposits/[id]/route.ts` absent),
so `/deposit/success` originally 404-fell-back to a placeholder.

**Frontend mitigation (Dec 29):** `lib/api-client.ts#fetchDeposit` now falls
back to the live `GET /api/deposits` list and resolves the matching `id`, so
polling reflects real webhook confirmations (`pending → succeeded` /
`failed`/`expired`/`underpaid` all handled in the success panel). Limitation:
if the return URL only carries `?checkout_id=` (not our deposit id) the row
can't be matched.

**Expected fix (backend):** add `GET /api/deposits/:id` (auth + ownership
check, same row shape as the list item) and/or accept `?checkout_id=`.

---

## 4. ⚠️ OPEN (GAP, worked around via SSR) — no catalog HTTP endpoints

`GET /api/services` and `GET /api/smm/services` do not exist. The curated
catalog tables ARE seeded (`otp_services`: 4 rows; `smm_services`: 3 Default
rows; `pricing_rules`: 6 active; `fx_rates`: usd_ngn) and
`POST /api/orders` / `POST /api/smm-orders` resolve from them.

**Frontend mitigation (Dec 29):** docs/10 §4/§5 explicitly allow SSR, so the
storefront reads the tables server-side (`lib/catalog-otp.ts`,
`lib/catalog-smm.ts`) and resolves prices with the same backend
`resolvePricing` / `getEffectiveFx` functions inside Suspense (request-time
`connection()`). Storefront prices match what POST charges.

**Optional follow-up (backend):** expose `GET /api/services` and
`GET /api/smm/services` if mobile/external clients need them. Not blocking.

---

## 5. ⚠️ OPEN (GAP, non-blocking) — no PATCH endpoint for pricing tiers

**Severity:** MEDIUM for Overwatch completeness — docs/10 §7 lists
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

## 6. ⚠️ OPEN (GAP, UX-minor) — `GET /api/orders` has no expiry timestamp

docs/10 §4 asks `/orders` to show a **countdown to expiry** for `pending`
orders. The live `GET /api/orders` row returns only `id, status, chargedKobo,
reasonCode, otpCode, phoneNumber, createdAt, updatedAt` — no `expiresAt` /
timeout deadline (the `orders` table has no expiry column either).

**Frontend action taken (Dec 29):** pending OTP orders show an honest live
"Waiting for SMS" **elapsed timer** (since `createdAt`) instead of a fake
countdown deadline. Server polling stays the source of truth for status.

**Expected fix (backend):** include `expiresAt` (ISO) per order in
`GET /api/orders` (e.g. dispatchedAt/createdAt + provider cancel/timeout
window) when available.

---

## 7. ⚠️ OPEN (GAP, UX-minor) — `GET /api/smm-orders` has no progress fields

docs/10 §5 asks the SMM orders tab for a "Still Dropping" **progress bar
(start_count → delivered)**. The live response returns `id, status, metric,
link, quantity, chargedKobo, refundedKobo, reasonCode, createdAt, updatedAt`
— the schema's `start_count` / `remains` columns are not exposed.

**Frontend action taken (Dec 29):** in-progress SMM orders show an
indeterminate "Still Dropping" progress bar (no fake percentage) plus quantity
and link. `partial` / `canceled` show the refunded amount from `refundedKobo`.

**Observation (backend quirk, minor):** an out-of-range quantity POST returned
400 to the client but still created + released an SMM order row
(`status: "released"`, `reasonCode: "provider_error"`, `refundedKobo: null`)
after holding and releasing the wallet amount. Wallet invariant stayed correct
(hold released), but ideally validate min/max before inserting the order row,
and return refundedKobo for released rows. Frontend maps unexpected statuses
(e.g. `released`) to a neutral refunded/canceled presentation.

**Expected fix (backend):** add `startCount`, `remains` (or `delivered`), and
`serviceName` to `GET /api/smm-orders` rows; validate quantity bounds before
order creation.

---

## 8. ⚠️ OPEN (IN PROGRESS on backend) — Rentals API/UI contract (Phase 4b)

Backend has an in-progress `packages/providers/src/otp/rental.ts` adapter
(uncommitted at recheck time) + expanded SMSPool mock, but there are **no
rental tables, no `/api/rentals*` routes, and no contract in docs/10** yet.
docs/10 §6 says do not build rental UI until Phase 4b ships.

**Frontend action:** `/rentals` remains unbuilt; waiting for schema + routes +
docs update. Note the existing provider adapter is committed by backend only.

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
- **Env vars are read at `next dev` boot:** `.env.local` was updated after the
  current dev server started (Sentry/Google keys added — all empty). Restart
  after populating `BACHS_SECRET_KEY` / `BACHS_WEBHOOK_SECRET`.
- **Google OAuth** is wired backend-side (`socialProviders.google` enabled only
  when both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set) and the
  auth forms already render a "Continue with Google" button.
- **SMM quota / min-max validation:** `POST /api/smm-orders` requires
  `smmServiceId` (UUID), strict `https://` link matching the metric's platform
  host, and a quantity inside the service's `min`/`max`. Frontend mirrors the
  link rules client-side (`lib/smm-validation.ts`) and previews prices with
  exact BigInt math (`lib/pricing-preview.ts`).
