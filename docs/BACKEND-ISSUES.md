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
- **#6 orders `expiresAt` — ✅ RESOLVED (E2E-verified).** `GET /api/orders`
  returns `expiresAt` (ISO, non-null for pending/canceling; estimate =
  dispatch/created + 20 min). The Jan 1 live E2E confirmed a non-null
  `expiresAt` on a real pending order; the `/orders` OTP tab shows an honest
  "Auto-refund in MM:SS" countdown.
- **#7 SMM progress fields — ⚠️ PARTIAL (fields returned, values broken).**
  `GET /api/smm-orders` returns `serviceName`, `startCount`, `remains`,
  `delivered`, but the Jan 1 E2E found the values don't populate: `serviceName`
  is always null (**#10**) and `startCount`/`remains`/`delivered` stay null
  during normal delivery (**#11**), so the determinate bar rarely shows. The
  frontend degrades gracefully to an indeterminate bar.
- **#8 rentals — API LANDED, frontend UI pending.** `GET /api/rentals`,
  `/api/rentals/catalog`, `/api/rentals/[id]`, `/cancel`, `/extend`, `/messages`
  are deployed (401 unauth). There is no `/rentals` storefront yet (Phase 4b
  UI); the landing "Rentals" band is marked **Coming soon**. Build it against
  the contract in `docs/11-rentals-api.md` when confirmed.
- **#9 SMM cost/margin leak — 🔴 NEW (OPEN).** `/api/smm/services` + the
  `/smm/order` SSR payload ship the raw upstream cost (`rateMicroUsd`) and the
  full margin formula (`markupBps`/`flatFeeKobo`/FX). Details below.
- **#10 `serviceName` always null — 🐞 NEW (backend bug).** The SMM order INSERT
  never sets `smm_service_id`. Details below.
- **#11 SMM progress fields never populate — ⚠️ NEW (backend gap).** The worker
  doesn't persist `start_count`/`remains` during delivery. Details below.
- **#2 `BACHS_SECRET_KEY` — still OPEN (config).** Unchanged; the live deposit
  checkout redirect remains blocked until the secret is populated.

**Live authenticated E2E retest — DONE (Jan 1).** Full order flow verified on
`:3000` + the dev DB: sign-up → email verify → seed wallet → `POST /api/orders`
(Telegram, charged ₦900) → `POST /api/smm-orders` (Instagram Followers, ₦500) →
wallet holds exact (₦10,000 → ₦8,600 available / ₦1,400 held, ledger matches) →
`expiresAt` non-null → 401 without session. All test data then deleted (DB
verified back to 0 e2e rows). Pricing audit: every retail price = upstream cost +
our markup (64–72% margins), API prices match to the kobo, 83% cost-guard passes.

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

## 6. ✅ RESOLVED (Jan 1 E2E) — `GET /api/orders` expiry timestamp

> **Status:** backend now returns `expiresAt`; verified live (non-null on a real
> pending order). Original gap description kept below for history.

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

## 7. ⚠️ PARTIAL (Jan 1 E2E) — `GET /api/smm-orders` progress fields

> **Status:** the fields (`serviceName`, `startCount`, `remains`, `delivered`)
> are now returned, but their values don't populate — see **#10** (serviceName
> null) and **#11** (progress never persisted). Original description kept below
> for history.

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

## 9. 🔴 OPEN (SECURITY / BUSINESS-SECRET) — SMM surface leaks upstream cost + margin formula

**Severity:** HIGH for pricing secrecy. The SMM catalog ships the raw upstream
cost rate AND the full retail-pricing formula to any visitor's browser.

**Evidence (Jan 1 audit + curl):** `GET /api/smm/services` returns, per item,
`rateMicroUsd` (e.g. `"900000"` = $0.90 per 1,000 IG followers — the exact
upstream cost) plus a top-level `pricing` block
(`fxRateMicroNgN: "1568000000"`, `flatFeeKobo`, `markupBps: 4000/5500`,
`roundingStepKobo`). The same data is embedded in the `/smm/order`
server-rendered RSC flight payload (`rateMicroUsd` ×3 + the `pricing` object).
A customer can therefore (a) compute our exact landed cost for any quantity
(`rate × qty / 1000`) and (b) invert the retail formula to recover our margin —
the margin is derivable from `markupBps` + any retail price even without the cost.

**Root cause:** the browser-side live price preview (`computeSmmPriceKobo` in
`lib/pricing-preview.ts`) needs the rate + tier pricing client-side, so
`lib/catalog-smm.ts` (`getSmmCatalog`) includes `rateMicroUsd` + the `pricing`
snapshots in `SmmCatalogItem` / `SmmCatalogData`. The OTP catalog is clean (no
cost fields) — this is SMM-only.

**Expected fix (backend-led, preferred):** add a price-preview endpoint (e.g.
`GET /api/smm/services/:id/price?qty=N`) that resolves the price server-side and
returns ONLY the kobo amount; drop `rateMicroUsd` + the `pricing` block from the
public `/api/smm/services` payload and from the SSR catalog handed to the order
form. Frontend will switch the order form to the preview endpoint.
**Interim frontend-only option (if backend can't ship quickly):** strip
`rateMicroUsd` + `pricing` from `getSmmCatalog()` and drop the arbitrary-quantity
live preview (show the server-computed min-qty "from" price; exact price at
submit) — closes the leak now but loses the live preview. *Awaiting owner
decision: backend endpoint vs frontend interim.*

**Recheck steps (frontend):** curl `/api/smm/services` + the `/smm/order` HTML →
confirm no `rateMicroUsd` / `markupBps` / `fxRateMicroNgN`; confirm the order
form still shows a price (new endpoint or min-qty fallback).

---

## 10. 🐞 OPEN (BUG) — `serviceName` is always null on SMM orders

**Severity:** MEDIUM (cosmetic on the frontend, but a data-integrity bug).

**Evidence (Jan 1 E2E + code read):** a freshly placed SMM order returns
`serviceName: null` from `GET /api/smm-orders`. Root cause: the order INSERT in
`dispatchSmmOrder` (`packages/providers/src/smm/dispatch.ts` ~232–251) sets
`userId, status, metric, link, quantity, rateMicroUsd, …, chargedKobo` but
**never sets `smmServiceId`**, so `smm_orders.smm_service_id` stays NULL. The GET
left-joins `smm_services` on `smm_service_id` to resolve `serviceName`, so it can
never match. The route DOES receive + validate the curated `smmServiceId` UUID —
it just isn't threaded through to the INSERT.

**Impact:** the `/orders` SMM tab can't show the curated service name; it falls
back to the metric label (e.g. "Instagram followers"). No crash, but the name
never renders for any order.

**Expected fix (backend):** pass the curated `service.id` into
`dispatchSmmOrder` and add `smmServiceId: params.smmServiceId` to the
`.values({...})` INSERT in dispatch.ts.

**Recheck steps (frontend):** place an SMM order → `GET /api/smm-orders` →
`serviceName` should equal the curated name (e.g. "Instagram Followers").

---

## 11. ⚠️ OPEN (GAP) — SMM progress fields never populate during delivery

**Severity:** MEDIUM (the docs/10 §5 "Still Dropping" progress bar can't show
real progress).

**Evidence (Jan 1 E2E + code read):** for a normal pending→in-progress order,
`startCount`, `remains`, and `delivered` all stay `null`. The upstream panel DOES
report these (`packages/providers/src/smm/client.ts` parses `start_count` /
`remains` into its response type), but nothing persists them:
- `start_count` is **never written** anywhere (no worker/provider code sets it).
- `remains` is **only written on `Partial` reconciliation**
  (`apps/worker/src/poll-smorders.ts:287`), not during normal delivery.
- `delivered` is derived API-side as `quantity − remains`, so it stays null while
  `remains` is null.

**Impact:** the `/orders` SMM tab's determinate progress bar (delivered/quantity)
essentially never appears — orders show the indeterminate "Still Dropping" bar
until a partial reconciliation happens to set `remains`.

**Expected fix (backend):** in the SMM status poller, persist `start_count` (and
`remains`/delivered) from the provider's reported progress on each poll (not just
on partial), so `GET /api/smm-orders` can drive a real progress bar.

**Recheck steps (frontend):** place an SMM order → let the worker poll →
`GET /api/smm-orders` should show non-null `startCount`/`remains`/`delivered` for
an in-progress order; the orders tab should render a determinate bar.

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
