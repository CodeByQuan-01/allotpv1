# AllOTP Frontend TODO

> Scope: **frontend only** (Quan's territory per `docs/10-frontend-build-guide.md`).
> Backend/API work is owned by the other AI — items marked **[PENDING API]** mean the
> screen can be built with mocked data until the route lands.
> Rules: never show provider names or USD costs · money is integer kobo → format as ₦
> with `tabular-nums` · Phosphor icons + shadcn/ui + Inter/JetBrains Mono.

---

## Phase A — Auth screens (backend ✅ live) — ✅ BUILT (customer 2FA skipped per owner)

> ✅ Live end-to-end verification PASSED Dec 28: sign-up (captcha-gated) →
> email-verify → sign-in (wrong-pw 401 / correct 200 + session) → get-session →
> sign-out → password-reset loop (via `scripts/probe-reset.ts`). All backend
> issues cleared — see `docs/BACKEND-ISSUES.md`.
> Note: email links route through Better Auth's API routes then redirect here —
> `/reset-password` is a query-param page (`?token=`), `/verify-email` handles
> `?verified=1` / `?error=` / `?token=`. Sign-up sends `callbackURL`,
> forgot-password sends `redirectTo`.

- [x] Auth layout shell (`components/auth/auth-shell.tsx` — centered card, logo, footer links)
- [x] `/sign-up` — name, email, password + **Turnstile** widget → `signUp.email` (+ "check your email" state)
- [x] `/sign-in` — email, password + Turnstile, `?callbackURL=` support, unverified-email state w/ resend button
      (customer 2FA prompt intentionally skipped)
- [x] `/verify-email` — reads `?token=`, confirms via `verifyEmail`, success/error states
- [x] `/forgot-password` — email + Turnstile → `requestPasswordReset`
      ✅ backend `sendResetPassword` hook landed Dec 27 (verified: 200 response).
      Full loop retest pending on backend issue #1 (sign-up broken). Email link
      shape: `<site>/reset-password/<token>` — matches this page.
- [x] `/reset-password` — token from `?token=` (API callback redirects here) + new password → `resetPassword`; invalid/expired state with "request new link"
- [x] `/account` — profile (name, email, verified badge + resend), **change password**
      (`authClient.changePassword`), sign out. **Staff-only 2FA enrollment**
      (`components/account/two-factor-security.tsx` — TOTP setup key + backup codes,
      visible only to role ∈ support/finance/owner; customers never see it and the API
      blocks them anyway). Google sign-in button is hidden when OAuth creds are unset.
- [x] `lib/auth-client.ts` (better-auth client), `lib/auth-errors.ts` (code → plain-English mapping),
      `components/auth/turnstile.tsx` (dependency-free Turnstile widget, `x-captcha-response` header)
- [x] Nav + hero CTAs now real `<Link>`s to `/sign-up` / `/sign-in` (were dead `/auth/*` routes)
- [ ] (deferred) shared password-strength meter — forms validate min-8 inline for now

## Phase B — Dashboard, wallet & deposits — ✅ BUILT + VERIFIED (Dec 29)

> Integration results: `next build` green; all pages 200; live session test
> passed for `GET /api/wallet` (`{availableKobo, heldKobo}` — exact shape match)
> and `GET /api/deposits` (`{deposits: []}`). Deposit **create** blocked only by
> empty `BACHS_SECRET_KEY` (config — BACKEND-ISSUES #2). `GET /api/deposits/:id`
> still missing (success page mock-fallbacks honestly — BACKEND-ISSUES #3).
> Code reviewed line-by-line: BigInt money math, snake_case PATCH bodies,
> `:user-invalid` a11y pattern, Suspense/Cache-Components compliance — all clean.

Original scope (all done):

Owner directive Dec 29: build everything that has a live API. Live: `POST /api/deposits/create`
(`{amountKobo}` → `{depositId, checkoutUrl, expiresAt}`; 401 unauth, 403 unverified, 400 min ₦1,000).
PENDING (mock-fallback with demo flag): `GET /api/wallet`, `GET /api/deposits`, `GET /api/deposits/:id`.

- [x] `lib/api-client.ts` — typed fetch helpers; on 404 fall back to mock + `mocked` flag (wallet/deposits now LIVE and shape-matched; `:id` still mocks)
- [x] `/dashboard` — post-signin hub: greeting, balance card, quick actions, empty-state activity
- [x] `/wallet` — available + held (kobo → ₦, tabular-nums), deposit CTA · ✅ LIVE `GET /api/wallet`
- [x] `/deposit` — amount input, **₦1,000 min** client validation, fee disclosure
      (1.5% capped ₦2,000 estimate + "fee calculated at checkout"), Proceed → `checkout_url` · ✅ LIVE
      (create itself blocked on BACHS_SECRET_KEY config — BACKEND-ISSUES #2)
- [x] `/deposit/success` — reads `?deposit_id=`/`?checkout_id=`, "awaiting confirmation" + 5s×24 poll · `fetchDeposit` falls back to live `GET /api/deposits` list (resolves by id → real status incl. succeeded/failed/expired/underpaid; BACKEND-ISSUES #3)
- [x] `/deposit/history` — deposits table · ✅ LIVE `GET /api/deposits`
- [x] Session-aware nav (Dashboard/Account when signed in) + sign-in redirect → `/dashboard`
- [x] Client-side auth guards on dashboard/wallet/history (redirect → /sign-in?callbackURL=); /deposit handles 401 inline by design

## Orders wave — ✅ BUILT (Jan 1)

`GET`+`POST /api/orders` and `GET`+`POST /api/smm-orders` are LIVE (anonymized,
rate-limited, emailVerified-gated). Catalog endpoints landed (BACKEND-ISSUES #4 resolved).

- [x] `/orders` — OTP order history from `GET /api/orders` (statuses per docs/10 §4:
      pending **countdown to `expiresAt`** with elapsed-timer fallback, received = copyable
      OTP code, refund reasons, needs_reconcile)
- [x] `/orders` SMM tab — determinate "Still Dropping" progress bar (delivered/quantity,
      BigInt math) from `GET /api/smm-orders`, indeterminate fallback for legacy rows
- [x] Purchase flows (`POST /api/orders`, `/api/smm-orders`) — wired via `/services/[app]`
      + `/smm/order` against the SSR catalog (one pricing path with the backend)
- [x] Dashboard "Orders" quick-action tile → `/orders`

## Phase C — Legal pages — ✅ BUILT

- [x] `/terms` — full legal copy. States: wallets **non-withdrawable**, refunds go only to the
      non-withdrawable wallet, third-party platforms may reject/ban accounts created with temp
      numbers, customer pays the 1.5% deposit fee
- [x] `/acceptable-use` — full legal copy. States: third-party ban risk, geo-restrictions
      (IR, KP, MM blocked), no fraud/abuse usage

## Phase D — OTP storefront & orders — ✅ BUILT

- [x] `/services` — OTP catalog grid, server-rendered from `getOtpCatalog()` (SSR; the
      `GET /api/services` endpoint shares the same loader). Real names/countries/prices.
- [x] `/services/[app]` — app detail: country, price, "Buy number" → `POST /api/orders`
      with a wallet-hold confirmation dialog + 401/402/403/422/429/5xx handling.
- [x] `/orders` — order history with status handling (see Orders wave above):
  - `pending` → "Waiting for SMS" + countdown to `expiresAt`
  - `received` → OTP code (JetBrains Mono, `tabular-nums`, copy button) + phone number
  - `captured` → "Fulfilled"
  - `released` / `refunded` / `expired` → "Expired / Cancelled" + reason + refund amount
  - `cancelled` → "Cancelled" + reason (`user_canceled`)
  - `needs_reconcile` → "Confirming order…" (never show raw error)
  - Reason codes shown plainly; anonymized tier labels only
- [x] Order status badge/pill + countdown components (shared: `components/orders/*`)

## Phase E — SMM storefront & orders — ✅ BUILT

- [x] `/smm` — catalog server-rendered from `getSmmCatalog()` (SSR; `GET /api/smm/services`
      shares the loader), `Default`-type services only, real "from" prices.
- [x] `/smm/order` — link input with live client-side validation (strict `https://`,
      platform-specific patterns), quantity with min/max enforcement, exact BigInt price
      preview; 409 overlapping URL+metric orders surface a clear error; no drip-feed in v1.
- [x] `/orders` SMM tab — determinate "Still Dropping" bar (delivered/quantity);
      `partial`/`canceled` refunded amounts shown.

## Phase F — Shared polish

- [ ] App-wide nav updates (sign-in/avatar state, wallet balance, orders link)
- [ ] Loading skeletons + empty states (Phosphor duotone icons) across all pages
- [ ] Toast/notification system (order placed, deposit confirmed, errors)
- [ ] Sentry browser integration (PII scrubbed: OTP codes, phone numbers)
- [ ] Slow-mobile-data pass: minimal JS on landing, server-rendered catalogs
- [ ] "Rates By Exchange Rate API" attribution link on pages showing FX-derived prices

## Phase 6 — Overwatch console (GO given by owner Dec 29 — subagent B)

All 6 API routes are LIVE (contracts read from source; all gated by `requireOverwatch`:
session + role ∈ {support,finance,owner} + twoFactorEnabled). Dark slate theme, pinned KPI strip.

- [x] `app/overwatch/layout.tsx` — dark theme wrapper + client-side role/2FA guard + pinned KPI live strip (poll ~30s) · ✅ `GET /api/overwatch/kpi`
- [x] Solvency & Runway card (User Liability, Provider Float w/ per-provider USD cents, Realized Net Profit breakdown, do-not-withdraw-below banner) · ✅ `GET /api/overwatch/solvency`
- [x] Refunds & Failed Orders — filterable (type/status/date/limit) + **CSV export** (API `?format=csv`) · ✅ `GET /api/overwatch/refunds`
- [x] FX & Repricing — spread_bps / manual override / base rate form (**PATCH**), effective rate + stale-24h warning, preview calculator table ($0.20/$0.50/$1/$5 w/ costGuardOk), **editable pricing tiers** (per-row diff-only PATCH) · ✅ `GET/PATCH /api/overwatch/fx` + `GET/PATCH /api/overwatch/pricing`
- [x] Provider Toggles — per-provider enabled switch + mode override select (mock/live_test/live/env), circuit-breaker + balance-staleness indicators · ✅ `GET/PATCH /api/overwatch/providers`
- [x] Audit Log — filterable (provider/reason/date) + pagination (limit/offset/total) · ✅ `GET /api/overwatch/audit`
- [x] Provider names ARE allowed here (internal console) — never on customer surfaces
- Built files: `app/overwatch/{page,layout,refunds,fx,providers,audit}.tsx`, `components/overwatch/**`, `lib/overwatch-client.ts` — all 6 pages 200, `next build` green (verified Dec 29).

## Blocked / waiting on backend

- [ ] **Rentals** `/rentals` storefront — backend API has LANDED (`GET /api/rentals`,
      `/catalog`, `/[id]`, `/cancel`, `/extend`, `/messages`; deployed, 401 unauth). Frontend
      not built yet (Phase 4b UI). The landing "Rentals" band is marked **Coming soon**. Build
      against the contract in `docs/11-rentals-api.md`.
- [x] Customer orders/services/SMM screens — **built** (Orders wave + Phases D/E).
- [x] Deposit-history/success live polling — `GET /api/deposits` + `GET /api/deposits/:id` are
      live; the success page polls `:id` (list fallback retained).
- [x] Overwatch pricing-tier editing — **done** via `GET/PATCH /api/overwatch/pricing`.

## Landing honesty pass — ✅ DONE (Jan 1)

Landing + marketing surfaces now render only real, orderable products from the live
catalog (no invented prices/services):

- [x] `/` OTP + SMM sections server-rendered from `getOtpCatalog()` / `getSmmCatalog()`
      (real names, real ₦ prices, real links to `/services/<key>` + `/smm/order?service=<id>`);
      fake "preview a demo number / simulate SMS" and "live total" modals removed.
- [x] `ProductsSection` — real "from" prices, CTAs → `/services` + `/smm`; nonexistent
      "Emails" band removed; dead `#anchor` CTAs fixed.
- [x] `ServicesSection` — SMS OTP card links to `/services`; Rentals marked "Coming soon";
      nonexistent Email-OTP card removed; fake live countdown removed.
- [x] Hero tagline, marquee, FAQ, and how-it-works no longer advertise email OTP / rentals /
      "300+ platforms" / "190+ countries"; FAQ fee wording corrected (customer pays 1.5%).
- [x] Footer placeholder toast links removed (only real Terms + Acceptable Use remain);
      dead legacy components deleted (`components/data.ts`, `otp-app-card.tsx`, `smm-card.tsx`).