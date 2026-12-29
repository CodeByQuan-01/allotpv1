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
- [x] `/account` — profile (name, email, verified badge + resend), sign out. **No 2FA section (skipped).**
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
- [x] `/deposit/success` — reads `?deposit_id=`/`?checkout_id=`, "awaiting confirmation" + 5s×24 poll · polls `GET /api/deposits/:id` (missing → honest mock — BACKEND-ISSUES #3)
- [x] `/deposit/history` — deposits table · ✅ LIVE `GET /api/deposits`
- [x] Session-aware nav (Dashboard/Account when signed in) + sign-in redirect → `/dashboard`
- [x] Client-side auth guards on dashboard/wallet/history (redirect → /sign-in?callbackURL=); /deposit handles 401 inline by design

## Orders wave — NEW APIs landed Dec 29 (not yet built)

`GET`+`POST /api/orders` and `GET`+`POST /api/smm-orders` are LIVE (anonymized,
rate-limited, emailVerified-gated). Catalog endpoints still missing (BACKEND-ISSUES #4).

- [ ] `/orders` — OTP order history from `GET /api/orders` (statuses per docs/10 §4:
      pending countdown, received = copyable OTP code, partial/refund reasons, needs_reconcile)
- [ ] `/orders` SMM tab — "Still Dropping" progress bar from `GET /api/smm-orders`
- [ ] Purchase flows (`POST /api/orders`, `/api/smm-orders`) — BLOCKED until catalog
      endpoints land (no way to discover serviceKey/country/min-max/price)
- [ ] Wire dashboard "Orders" quick-action tile (currently "coming soon") to `/orders`

## Phase C — Legal pages

- [ ] `/terms` — full legal copy (replace placeholder). Must state: wallets **non-withdrawable**,
      refunds go only to non-withdrawable wallet, third-party platforms may reject/ban accounts
      created with temp numbers, customer pays 1.5% deposit fee
- [ ] `/acceptable-use` — full legal copy (replace placeholder). Must state: third-party ban risk,
      geo-restrictions (IR, KP, MM blocked), no fraud/abuse usage

## Phase D — OTP storefront & orders

- [ ] `/services` — OTP catalog grid (6–8 popular apps), server-rendered, prices from
      `pricing_rules` · **[PENDING API]** `GET /api/services` (or SSR)
- [ ] `/services/[app]` — app detail: country picker, price, "Buy number" → order creation +
      wallet-hold confirmation dialog · **[PENDING API]** `POST /api/orders`
- [ ] `/orders` — order history with status handling:
  - `pending` → "Waiting for SMS" + countdown to expiry
  - `received` → OTP code (JetBrains Mono, `tabular-nums`, copy button) + phone number
  - `captured` → "Fulfilled"
  - `released` / `refunded` / `expired` → "Expired / Cancelled" + reason + refund amount
  - `cancelled` → "Cancelled" + reason (`user_canceled`)
  - `needs_reconcile` → "Confirming order…" (never show raw error)
  - Reason codes shown plainly: `no_sms_received`, `otp_expired`, `user_canceled`,
    `provider_error`, `out_of_stock`, `price_guard_exceeded`
  - Anonymized tier labels only (`Option A — Standard` etc.)
  · **[PENDING API]** `GET /api/orders`, `GET /api/orders/:id`
- [ ] Order status badge/pill component + countdown component (shared)

## Phase E — SMM storefront & orders

- [ ] `/smm` — catalog (3–4 starter highlights + "View all →"), Option A/B labels,
      `Default`-type services only · **[PENDING API]** `GET /api/smm/services` (or SSR)
- [ ] `/smm/order` — link input with **live client-side validation** (strict `https://`,
      platform-specific URL patterns), metric selector, quantity with min/max enforcement,
      price preview; reject overlapping URL+metric orders with clear error;
      no drip-feed/runs/interval controls in v1 · **[PENDING API]** `POST /api/smm-orders`
- [ ] `/orders` SMM tab — "Still Dropping" progress bar (start_count → delivered),
      `partial` → refunded amount shown, `canceled` → full refund shown ·
      **[PENDING API]** `GET /api/smm-orders`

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

- [ ] `app/overwatch/layout.tsx` — dark theme wrapper + client-side role/2FA guard + pinned KPI live strip (poll ~30s) · ✅ `GET /api/overwatch/kpi`
- [ ] Solvency & Runway card (User Liability, Provider Float w/ per-provider USD cents, Realized Net Profit breakdown, do-not-withdraw-below banner) · ✅ `GET /api/overwatch/solvency`
- [ ] Refunds & Failed Orders — filterable (type/status/date/limit) + **CSV export** (API `?format=csv`) · ✅ `GET /api/overwatch/refunds`
- [ ] FX & Repricing — spread_bps / manual override / base rate form (**PATCH**), effective rate + stale-24h warning, preview calculator table ($0.20/$0.50/$1/$5 w/ costGuardOk), pricing tiers **read-only** (⚠️ no tier PATCH endpoint exists — flag gap) · ✅ `GET/PATCH /api/overwatch/fx`
- [ ] Provider Toggles — per-provider enabled switch + mode override select (mock/live_test/live/env), circuit-breaker + balance-staleness indicators · ✅ `GET/PATCH /api/overwatch/providers`
- [ ] Audit Log — filterable (provider/reason/date) + pagination (limit/offset/total) · ✅ `GET /api/overwatch/audit`
- [ ] Provider names ARE allowed here (internal console) — never on customer surfaces

## Blocked / waiting on backend (do NOT build yet)

- [ ] **Rentals** `/rentals` — wait for Phase 4b (`RentProvider`)
- [ ] Customer orders/services/SMM screens — routes still PENDING (`/api/orders`, `/api/services`,
      `/api/smm-orders`, `/api/smm/services`); build when they land (mock-first per docs/10 §0 if needed)
- [ ] Deposit-history/success live polling — **[PENDING API]** until `GET /api/deposits*` lands
      (mock-fallback meanwhile, flagged in UI)
- [ ] Overwatch pricing-tier editing — no PATCH endpoint for `pricing_rules` yet (display-only for now)