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

## Phase B — Wallet & deposits

- [ ] `/wallet` (or dashboard) — available + held balance (kobo → ₦), CTA to deposit · **[PENDING API]** `GET /api/wallet`
- [ ] `/deposit` — amount input with **₦1,000 min** client-side validation, fee disclosure line
      ("₦2,000.00 + ₦30.00 fee = ₦2,030.00 total", note "fee calculated at checkout"),
      "Proceed to payment" → redirect to Bachs `checkout_url` · ✅ `POST /api/deposits/create`
- [ ] `/deposit/success` — reads `?checkout_id=`, shows "awaiting confirmation", polls deposit status
      until `succeeded` · **[PENDING API]** `GET /api/deposits/:id`
- [ ] `/deposit/history` — table (amount, status, fee, date) · **[PENDING API]** `GET /api/deposits`
- [ ] Wallet balance display component reused in nav/header (available + held)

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

## Blocked / waiting on backend (do NOT build yet)

- [ ] **Rentals** `/rentals` — wait for Phase 4b (`RentProvider`)
- [ ] **Overwatch admin** `/overwatch/*` — wait for Phase 6 (dark slate, KPI live strip,
      Solvency & Runway, Refunds & Failed Orders + CSV export, FX & Repricing,
      Provider Toggles, Audit Log)
- [ ] Deposit-history/success polling — **[PENDING API]** until `GET /api/deposits*` lands
      (build UI with mocks meanwhile, flag as mocked)