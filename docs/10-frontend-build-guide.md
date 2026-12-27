# Frontend Build Guide — AllOTP

> **Purpose:** This is the contract between the backend (built & tested by the AI) and
> the frontend (built by Quan). It lists every screen, component, and API integration
> the frontend needs, so neither side builds orphaned work. Read this before building
> any UI. Backend API contracts here are stable unless marked **PENDING**.

---

## 0. Ownership Boundary

| Area | Owner | Status |
|------|-------|--------|
| Database schema, ledger, migrations | AI | ✅ Done (Phases 1–5) |
| Auth backend (Better Auth) | AI | ✅ Done (Phase 2) |
| Payment backend (Bachs) | AI | ✅ Done (Phase 3) |
| OTP providers + routing | AI | ✅ Done (Phase 4) |
| SMM providers + routing | AI | ✅ Done (Phase 5) |
| Background workers (polling, reconcile) | AI | ✅ Done |
| Mock providers (dev) | AI | ✅ Done |
| **Order/wallet/catalog HTTP APIs** | AI | ⚠️ **PENDING** (dispatch services exist; HTTP routes not yet wired) |
| **All UI screens & components** | **Quan** | ⬜ You build |
| Landing page, nav, hero, cards | Quan | ✅ Already built |

**Rule:** The AI never builds UI beyond minimal placeholders. The frontend integrates
against the API contracts below. If an API is marked PENDING, the frontend can be built
with mocked data until the route lands — but flag it.

---

## 1. Design System (from `docs/08-ui-design-system.md`)

- **Icons:** Phosphor Icons (`@phosphor-icons/react`) — `regular` for nav, `duotone` for
  feature/empty states, `fill` for active badges.
- **Components:** shadcn/ui (Radix + Tailwind CSS) in `components/ui/`.
- **Fonts:** `Inter` (sans) + `JetBrains Mono` (mono). Use **`tabular-nums`** on ALL
  prices, IDs, OTP codes, countdowns, and ledger columns.
- **Storefront:** light, fast on slow mobile data. Uncluttered.
- **Overwatch (admin):** dark slate theme, pinned KPI live strip.
- **Anonymization:** NEVER show provider names (HeroSMS, Tiger SMS, SMSPool, JAP,
  MoreThanPanel) or USD upstream costs. Use tier labels only (see §4, §5).

---

## 2. Authentication (Phase 2 — backend ✅ live)

**Backend:** Better Auth at `/api/auth/*` (email + password, Turnstile captcha, admin
roles, optional 2FA). Email verification required before deposits/orders.

### 2FA policy (important)
- **Regular customers: NO 2FA at all.** They sign up / sign in with email + password
  (+ Turnstile) only. The 2FA enable/manage endpoints are BLOCKED for `role = "user"`
  at the API layer, so there is no "enable 2FA" UI to build for customers — do NOT add
  one to `/account`.
- **Overwatch admins (support/finance/owner): 2FA is MANDATORY** (TOTP + encrypted
  backup/recovery codes). Enforced by `requireOverwatch()` on every `/overwatch/*` page
  + API. The 2FA setup UI (QR + backup codes) lives ONLY in the Overwatch admin flow,
  not in customer account settings.

### Screens to build
| Route | Screen | API integration |
|-------|--------|-----------------|
| `/sign-up` | Email, password, name + Turnstile widget | `POST /api/auth/sign-up/email` |
| `/sign-in` | Email, password + Turnstile; if 2FA enabled → OTP prompt | `POST /api/auth/sign-in/email`, `POST /api/auth/two-factor/*` |
| `/verify-email` | Reads `?token=`, confirms | `POST /api/auth/verify-email` |
| `/forgot-password` | Email input | `POST /api/auth/request-password-reset` |
| `/reset-password` | Token + new password | `POST /api/auth/reset-password` |
| `/account` | Profile, change password, sign out. **NO 2FA controls for customers** (2FA is staff-only). | `GET/PATCH /api/auth/*` |

**Better Auth client:** use `better-auth/client/client` with the emailPassword +
twoFactor + admin client plugins. The session is cookie-based.

**Note:** Email verification emails are logged to the server console in dev (Mailpit
SMTP at `localhost:1025` / UI at `localhost:8025` is wired in docker-compose but the
send function isn't connected yet — AI task before launch).

---

## 3. Wallet & Deposits (Phase 3 — backend ✅ live)

**Backend:** `POST /api/deposits/create` (live). Deposit history API is **PENDING**.

### Fee policy — CUSTOMER PAYS FEE
- The customer pays the 1.5% Bachs processing fee **on top** of their deposit.
- Deposit ₦2,000 → customer pays **₦2,030** at Bachs checkout → wallet credited
  **₦2,000**.
- **UI must show this clearly** at the deposit step: "₦2,000.00 + ₦30.00 fee = ₦2,030.00
  total" so there are no support tickets. (Fee is calculated by Bachs at checkout; the
  exact fee comes back on the webhook. Show an estimate with "fee calculated at checkout".)
- **Minimum deposit: ₦1,000.** Enforce client-side + show the error.
- Payment methods: **NGN bank transfer + Pay with OPay ONLY.** No cards. Bachs hosts the
  checkout — you redirect to `checkout_url`.

### Screens to build
| Route | Screen | API integration |
|-------|--------|-----------------|
| `/wallet` (or dashboard) | Available balance, held balance (kobo → ₦), CTA to deposit | `GET /api/wallet` **PENDING** |
| `/deposit` | Amount input (₦1,000 min), fee disclosure, "Proceed to payment" → redirect to Bachs | `POST /api/deposits/create` ✅ |
| `/deposit/success` | Reads `?checkout_id=`, shows "awaiting confirmation" (webhook credits wallet) | poll `GET /api/deposits/:id` **PENDING** |
| `/deposit/history` | Table of deposits (amount, status, fee, date) | `GET /api/deposits` **PENDING** |

**Deposit flow:** create → redirect to Bachs `checkout_url` → customer pays → Bachs
webhook (`collection.succeeded`) credits wallet → user returns. **Never trust the
browser redirect** — the wallet is credited only by the verified webhook. Show
"awaiting confirmation" and poll until the deposit status flips to `succeeded`.

---

## 4. OTP Orders (Phase 4 — backend ✅ live, HTTP API PENDING)

**Backend:** dispatch service + 3-tier waterfall + auto-refund are built and tested.
The **HTTP routes** (`POST /api/orders`, `GET /api/orders`) are **PENDING** (AI task).

### Anonymized tiers (NEVER show provider names)
- `Option A — Standard` (HeroSMS), `Option B — Backup` (Tiger SMS), `Option C — High Success` (SMSPool).
- Customer sees ONE chosen tier label, never which upstream served it.

### Screens to build
| Route | Screen | API integration |
|-------|--------|-----------------|
| `/services` | OTP app catalog (6–8 popular apps), server-rendered, each with price from `pricing_rules` | `GET /api/services` **PENDING** (or SSR) |
| `/services/[app]` | App detail: country picker, price, "Buy number" | `POST /api/orders` **PENDING** |
| `/orders` | Order history (see statuses below), poll our DB (never upstream) | `GET /api/orders` **PENDING** |

### Order statuses to display (`/orders`)
| Status | UI |
|--------|-----|
| `pending` | "Waiting for SMS" + **countdown** to expiry |
| `received` | Show **OTP code** (JetBrains Mono, `tabular-nums`, copy button) + phone number |
| `captured` | "Fulfilled" (code delivered) |
| `released` / `refunded` | "Expired / Cancelled" + **reason** + refund amount |
| `expired` | "Expired" + reason (`otp_expired`) + refund shown |
| `cancelled` | "Cancelled" + reason (`user_canceled`) |
| `needs_reconcile` | "Confirming order…" (don't show error to user) |

**Reason codes** (show plainly): `no_sms_received`, `otp_expired`, `user_canceled`,
`provider_error`, `out_of_stock`, `price_guard_exceeded`.

**Wallet hold:** creating an order places a **hold** (available → held). On delivery it's
**captured**; on failure/expiry it's **released/refunded** to the wallet. The `/wallet`
balance should reflect `available_kobo` (spendable) and optionally `held_kobo` (pending).

---

## 5. SMM Orders (Phase 5 — backend ✅ live, HTTP API PENDING)

**Backend:** dispatch + link validation + partial-refund math + batch polling are built
and tested. **HTTP routes** (`POST /api/smm-orders`, `GET /api/smm-orders`) are **PENDING**.

### Anonymized labels (NEVER show provider names)
- `Option A — Standard` (JAP), `Option B — Backup` (MoreThanPanel).
- Internal mapping only — never displayed.

### Constraints the UI must enforce
- **Only `type === "Default"` services** are sellable in v1. Hide/reject others.
- **Strict `https://` links only.** Validate platform-specific URL patterns client-side
  (e.g., instagram_followers → instagram.com) AND server-side. Invalid links can be
  accepted and charged by the panel, so we reject before dispatch.
- **No overlapping orders:** the same normalized URL + metric with an active order is
  rejected (overlapping orders are non-refundable). Show a clear error.
- **Drip-feed disabled in v1:** `quantity` is the total (no `runs`/`interval` controls).

### Screens to build
| Route | Screen | API integration |
|-------|--------|-----------------|
| `/smm` | SMM catalog (3–4 starter highlights + "View all →"), Option A/B labels | `GET /api/smm/services` **PENDING** (or SSR) |
| `/smm/order` | Link input (live validation), metric, quantity (respect min/max), price preview | `POST /api/smm-orders` **PENDING** |
| `/orders` (SMM tab) | "Still Dropping" progress bar (start_count → delivered), Partial (auto-refunded amount shown) | `GET /api/smm-orders` **PENDING** |

### SMM order statuses
| Status | UI |
|--------|-----|
| `pending` / `in_progress` / `processing` | "Still Dropping" + progress bar |
| `completed` | "Fulfilled" |
| `partial` | "Partial" + **refunded amount** (auto-calculated) |
| `canceled` | "Canceled" + full refund shown |
| `needs_reconcile` | "Confirming order…" |

---

## 6. Rentals (Phase 4b — FUTURE, not yet built)

**Status:** NOT built. The `rental.sms` / `rental.expiring` webhook events are scaffolded
as no-ops. Do not build rental UI until the AI ships Phase 4b (`RentProvider`).

When it lands, expect: `/rentals` (active rentals, countdown to `expires_at`, full
chronological SMS inbox polled from our DB, **Extend** button only where supported,
anonymized tier labels `Option A — Extended Rental` / `Option B — Standard Rental`).

---

## 7. Overwatch Admin Console (Phase 6 — backend STARTED)

**Status:** Backend foundation is live. This is a **private, role-restricted,
mandatory-2FA** console. Every `/api/overwatch/*` route is gated by
`requireOverwatch()` (role ∈ support/finance/owner + `twoFactorEnabled`). UI is yours.

**Live backend endpoints (gated, JSON):**
| Method | Endpoint | Returns |
|--------|----------|---------|
| `GET` | `/api/overwatch/solvency` | User Liability, Upstream Provider Float (USD), Realized Withdrawable Net Profit (customer-borne fee accounting), withdrawal invariant |
| `GET` | `/api/overwatch/kpi` | Users, OTP/SMM order counts, pending/needs-reconcile, deposit volume, failover count |

**PENDING backend endpoints (AI to build):**
| Method | Endpoint | Purpose |
|--------|----------|---------|
| `GET` | `/api/overwatch/refunds` | Refunds & Failed Orders table (filterable, CSV export) |
| `GET/PATCH` | `/api/overwatch/fx` | FX & Repricing (spread_bps, manual override, standard/premium tiers, 83% cost guard, preview calculator) |
| `GET/PATCH` | `/api/overwatch/providers` | Provider Toggles |
| `GET` | `/api/overwatch/audit` | Audit Log (failover events) |

When building the UI:

- **Gate:** `role ∈ {support, finance, owner}` + `twoFactorEnabled === true` + 2FA-verified
  session on every `/overwatch/*` page and `/api/overwatch/*` route.
- **Theme:** dark slate, pinned KPI live strip.
- **Cards/tables:** Live strip, Solvency & Runway (User Liability, Upstream Provider
  Float, Realized Withdrawable Net Profit), Refunds & Failed Orders (filterable, CSV
  export), FX & Repricing (spread_bps, manual override, standard/premium tier controls,
  83% cost guard indicator, live preview calculator for $0.20/$0.50/$1.00/$5.00),
  Provider Toggles, Audit Log (failover events).

**2FA setup for admins:** TOTP QR codes render locally in-browser (better-auth twoFactor
client). Backup recovery codes are encrypted.

---

## 8. Public Pages

| Route | Screen | Status |
|-------|--------|--------|
| `/` | Landing: 6–8 popular OTP apps + 3–4 SMM highlights + "View all →" | ✅ Built (Quan) |
| `/terms` | Terms of Service | ⚠️ Minimal placeholder exists — **needs full legal copy** |
| `/acceptable-use` | Acceptable Use Policy | ⚠️ Minimal placeholder exists — **needs full legal copy** |

**Legal copy must state explicitly:**
- Wallets are **non-withdrawable**; refunds go only to the non-withdrawable wallet.
- Third-party platforms **may reject/ban** accounts created with temporary numbers.
- Customer pays the deposit processing fee (Bachs 1.5%, added at checkout).
- Geo-restrictions: Iran (IR), North Korea (KP), Myanmar (MM) are blocked.

---

## 9. API Contract Reference

### Live now (backend ✅)
| Method | Endpoint | Purpose |
|--------|----------|---------|
| `*` | `/api/auth/*` | Better Auth (sign-up, sign-in, session, verify-email, 2FA, admin) |
| `POST` | `/api/deposits/create` | Create Bachs checkout → returns `{ depositId, checkoutUrl, expiresAt }` |
| `POST` | `/api/webhooks/bachs` | Bachs webhook (provider-facing, not frontend) |
| `POST` | `/api/webhooks/{herosms,tigersms,smspool}` | OTP webhooks (provider-facing) |

### PENDING (AI to build — frontend can mock until then)
| Method | Endpoint | Purpose |
|--------|----------|---------|
| `GET` | `/api/wallet` | `{ availableKobo, heldKobo }` |
| `GET` | `/api/deposits` | Deposit history |
| `GET` | `/api/deposits/:id` | Poll a deposit's status |
| `POST` | `/api/orders` | Create OTP order (places hold, dispatches) |
| `GET` | `/api/orders` | Order history (poll our DB) |
| `GET` | `/api/orders/:id` | Order detail (code, status, refund) |
| `GET` | `/api/services` | OTP catalog (apps + prices) |
| `POST` | `/api/smm-orders` | Create SMM order (link validation + hold + dispatch) |
| `GET` | `/api/smm-orders` | SMM order history |
| `GET` | `/api/smm/services` | SMM catalog (Default-type only, Option A/B) |
| `*` | `/api/overwatch/*` | Admin (Phase 6) |

**Money convention:** all amounts are **integer kobo** (`bigint`). Format as ₦ in the UI
(kobo ÷ 100, `tabular-nums`). Never parse/display floats for money.

---

## 10. Build Order Suggestion (frontend)

1. **Auth screens** (sign-up, sign-in, verify-email, account) — backend is live.
2. **Wallet + deposit** — `POST /api/deposits/create` is live; build `/deposit` + fee
   disclosure now. History/success polling needs PENDING APIs (mock or wait).
3. **Terms + acceptable-use** full legal copy.
4. **OTP `/services` + `/orders`** and **SMM `/smm`** — build UI with mocked data; wire
   to real APIs when the PENDING routes land.
5. **Overwatch** — wait for Phase 6.
6. **Rentals** — wait for Phase 4b.

---

## 11. What the AI Will NOT Build (your territory)

- Any `app/**/page.tsx` screen (beyond the minimal terms/acceptable-use placeholders).
- Any React component in `components/`.
- Any styling, layout, or client-side state.

## 12. What the AI WILL build next (backend, so nothing is orphaned)

- The **PENDING HTTP routes** in §9 (orders, wallet, deposits history, catalogs) so your
  screens have real endpoints to call.
- Phase 4b (rentals), Phase 6 (Overwatch API), Phase 7 (storefront support, alerts, backups).

**If you need an endpoint that isn't listed, ask before building UI against it** — the AI
will add the route so there's always a frontend for every backend feature and vice versa.
