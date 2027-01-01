# 11 — Rentals API Contract (Phase 4b)

**Status:** SHIPPED (backend complete). This is the contract for the `/rentals`
UI (docs/10 §6) and any other client. Everything an authenticated user can do
with long-term rental numbers lives here.

**Source of truth:** `app/api/rentals/**`, `app/api/webhooks/smspool/route.ts`
(rental.* events), `apps/worker/src/poll-rentals.ts`,
`packages/providers/src/otp/rental.ts` + `rental-webhook.ts`,
migration `0012_rentals.sql`.

---

## 0. Conventions (apply to EVERY endpoint)

| Rule | Detail |
| --- | --- |
| Auth | Session cookie (better-auth). `401` when absent. |
| Money | Integer **kobo as strings** (`"48000"`). Never floats, never naira. |
| Time | ISO-8601 UTC strings (`expiresAt`, `createdAt`, `receivedAt`). |
| Errors | `{ "error": "<human message>", ... }` with a meaningful HTTP status. Some errors carry extra fields (`reason`, `rentalId`, `pendingReconcile`) — documented per endpoint. |
| Anonymization | **Never** returns provider names, rental codes (upstream ids), landed/upstream costs, FX internals, or catalog internals. Product names/regions/service names are customer-safe. |
| Rate limits | In-memory fixed window per user + IP. `429` with `Retry-After`. Purchase is tightest (5/min/user). |
| Idempotency | `POST /api/rentals` accepts an `Idempotency-Key` header (1–128 printable ASCII; body `idempotencyKey` also accepted). Replays return the ORIGINAL rental with `"replayed": true` — exact-once, no second charge. Generate a fresh key per purchase (SMSPool's upstream replay window is 24h; a local replay always returns the original row). |

**Rental statuses** (`rental.status`):

| Status | Meaning | UI guidance |
| --- | --- | --- |
| `pending` | Hold placed; provisioning in flight (or being retried by the worker with the same idempotency key). | Spinner / "Provisioning…"; poll detail. |
| `active` | Number live, receiving SMS. | Full UI: countdown, inbox, Extend (if extendable), Cancel (if eligible). |
| `expired` | Past `expiresAt` (worker sweeps; **no refund** — expiry never credits). | Greyed out; "Expired". |
| `cancelled` | Purchase failed pre-activation (hold released) or user-cancelled refund completed. | Show `reasonCode` + `refundedKobo`. |
| `refunded` | User-canceled refund confirmed upstream + credited. | "Refunded ₦X". |
| `needs_reconcile` | Upstream state uncertain (timeout mid-flight, surprise auto-extend, unconfirmed refund). **Money is never guessed.** Flag `needsReconcile: true` is also exposed. | "Under review" badge; no actions. |

**Anonymized tier label** (docs/05 §UI): products are presented as generic
rental options — the API returns product `name`/`region` from the catalog and
an `extendable` boolean. Do NOT surface upstream provider names anywhere.

---

## 1. `GET /api/rentals/catalog`

Active rental products with **live-resolved** prices (current FX + active
`rental` pricing tier rule). No auth-gated data beyond the session.

**Response `200`:**

```jsonc
{
  "products": [
    {
      "id": "101",                      // pass to POST /api/rentals as productId
      "name": "Nigeria — Telegram Rental (1-7 days)",
      "region": "Nigeria",
      "extendable": false,              // true → show Extend button when active
      "services": [                     // pick one as serviceId when buying multi-service products
        { "id": "950", "name": "Telegram" }
      ],
      "refund": {
        "refundable": true,             // is_refundable === 1
        "withinHours": 2,               // cancel window after purchase
        "minDays": 0                    // minimum duration eligible for refund (0 = no floor)
      },
      "durationOptions": [
        { "days": 1, "priceKobo": "19000", "unavailableReason": null },
        { "days": 7, "priceKobo": null, "unavailableReason": "price_guard_exceeded" }
      ]
    }
  ]
}
```

- `durationOptions[].priceKobo` is the exact amount a purchase will charge
  (same BigInt math as `POST /api/rentals` — safe to preview).
- `unavailableReason`: `"price_guard_exceeded"` (margin guard) or
  `"pricing_unavailable"` (FX/rules lookup failed). Render the option
  disabled with a generic message; other options may still work.
- `503` only when the whole catalog fetch fails.

**Pricing tier rule** (docs/06, implemented in `rentalTierFor`):
`premium` when the product is extendable (`type === 1`) OR days ≥ 7;
otherwise `standard`. You don't need to compute this — prices come resolved.

---

## 2. `POST /api/rentals` — purchase

Requires `emailVerified` (`403` otherwise).

**Request:**

```jsonc
{
  "productId": "101",       // required, from catalog
  "days": 1,                // required, positive integer, must exist in the product's pricing map
  "serviceId": "950",       // REQUIRED for multi-service products; omit for single-service
  "idempotencyKey": "…"     // optional (header `Idempotency-Key` preferred) — exact-once
}
```

**Flow:** pricing snapshot (immutable) → wallet hold → upstream purchase
(`Idempotency-Key` = our rental row UUID, 24h replay) → capture on success /
release on pre-activation failure / `needs_reconcile` on uncertainty.

**Responses:**

| Status | Body | Meaning |
| --- | --- | --- |
| `200` | `{ "rentalId", "status": "active", "chargedKobo", "expiresAt" }` | Provisioned + captured. |
| `200` | `{ "rental": {…}, "replayed": true }` | Idempotency replay — the original rental. |
| `202` | `{ "rentalId", "status": "pending", "pendingReconcile": true, "chargedKobo" }` | Upstream timed out; the rental may exist. Hold kept; worker retries with the same key. Poll `GET /api/rentals/[id]`. |
| `400` | `{ "error" }` | Bad body / missing serviceId / bad idempotency key format. |
| `402` | `{ "error": "Insufficient wallet balance", "rentalId"?, "status"?: "cancelled" }` | Wallet hold or upstream balance. |
| `404` | `{ "error": "Unknown rental product" }` | productId not in catalog. |
| `422` | `{ "error": "Invalid duration for this product" }` or `{ "error": "price_guard_exceeded" }` | |
| `429` | rate limited | |
| `503` | `{ "error": "No numbers available right now", "rentalId", "status": "cancelled" }` | Out of stock (hold released). |
| `502` | `{ "error": "Purchase failed", "rentalId", "status": "cancelled" }` | Definite upstream failure (hold released). |

On any non-2xx where `rentalId` is returned, the rental row exists in
`GET /api/rentals` with terminal status + `reasonCode` — safe to show history.

---

## 3. `GET /api/rentals` — history

Query: `limit` (default 50, **cap 100**), newest first.

```jsonc
{
  "rentals": [
    {
      "id": "uuid",
      "status": "active",
      "serviceName": "Telegram",
      "phoneNumber": "+234800670000",   // the customer's own number — show it
      "days": 7,
      "extendedDays": 0,
      "expiresAt": "2027-01-07T00:00:00.000Z",  // countdown target; null only for never-provisioned rows
      "chargedKobo": "2370000",         // TOTAL paid (purchase + extensions)
      "purchaseChargedKobo": "2370000",
      "extensionChargedKobo": "0",
      "refundedKobo": null,
      "reasonCode": null,
      "needsReconcile": false,
      "createdAt": "…", "updatedAt": "…"
    }
  ]
}
```

---

## 4. `GET /api/rentals/[id]` — detail

`404` for unknown ids AND other users' rentals (no id-existence leak).

```jsonc
{
  "rental": {
    // …all fields from §3…
    "messageCount": 3,
    "canExtend": true,        // active + product extendable + not expired
    "canCancel": false,       // live refundEligibility() result
    "cancelReason": "sms_already_received"  // present ONLY when canCancel === false
  }
}
```

**`cancelReason` values** (the pure `refundEligibility` matrix, docs/05):
`not_refundable` · `below_refund_min_days` · `refund_window_expired` ·
`sms_already_received` — plus `null`-omitted when eligible. Use these to
render *why* the Cancel button is disabled. Eligibility = refundable product
AND `days + extendedDays ≥ refund.minDays` AND within `refund.withinHours` of
purchase AND **zero** SMS received.

---

## 5. `GET /api/rentals/[id]/messages` — SMS inbox

Served **entirely from our DB** (webhook + worker fill it). Clients may poll
as often as they like — the 3s throttle (`RENTAL_MESSAGES_MIN_INTERVAL_MS`)
applies to OUR upstream calls only, never to this endpoint.

Query: `limit` (default 100, cap 500), `order=asc|desc` (default asc).

```jsonc
{
  "messages": [
    {
      "id": "uuid",
      "rawSms": "Your verification code is 482910…",  // full text, append-only
      "otpCode": "482910",        // locally extracted (regex) — copyable chip; null when none found
      "receivedAt": "2026-12-30T12:00:00.000Z"
    }
  ],
  "count": 1
}
```

`Cache-Control: no-store`. Append-only guarantee: stored messages are never
overwritten or deleted.

---

## 6. `POST /api/rentals/[id]/extend`

Body: `{ "days": number }` (positive integer).

Re-priced at extension time with **current** FX + pricing rules (never the
purchase snapshot). Hold → upstream extend → capture.

| Status | Body | Meaning |
| --- | --- | --- |
| `200` | `{ "rental": {…} }` | Extended + captured (`expiresAt`, `extendedDays`, `extensionChargedKobo`, `chargedKobo` updated). |
| `202` | `{ "rental": {…}, "pendingReconcile": true }` | Upstream timed out; hold kept; worker reconciles via `/rental/info` (capture or release — the hold can never strand). |
| `402` | insufficient wallet (hold) or provider balance | |
| `409` | not active / expired / product not extendable | |
| `422` | invalid extension duration / price guard | |
| `502`/`500` | definite failure — hold released, rental untouched | |

Show the Extend button only when `canExtend` is true (detail endpoint).

---

## 7. `POST /api/rentals/[id]/cancel`

User-canceled refund. **Ordering guarantee: no local credit until upstream
confirms.** Upstream `/rental/refund` runs first; the local
`active → refunded` transition + wallet credit are race-locked (a concurrent
cancel/SMS/worker path can never double-credit).

| Status | Body | Meaning |
| --- | --- | --- |
| `200` | `{ "rental": {…status "refunded"…}, "refundedKobo": "…" }` | Refunded: full `chargedKobo + extensionChargedKobo` back to wallet (ledger `refund`, reason `user_canceled`). |
| `200` | `{ "rental": {…} }` | A concurrent cancel already completed it — serve current state. |
| `202` | `{ "error": "Refund pending confirmation…", "rentalId", "status": "active", "pendingReconcile": true }` | Upstream timeout — **no credit yet**; `needsReconcile` flag + `reasonCode: "cancel_timeout"`; Overwatch resolves. Never retry-charge the user. |
| `409` | `{ "error": "This rental is no longer refundable", "reason": "<cancelReason>" }` | Eligibility matrix said no (or upstream rejected: SMS arrived in the gap). |
| `409` | not active | |

---

## 8. Webhook behavior (for reference — no frontend action)

`POST /api/webhooks/smspool` (signature-verified, event-id deduped):

- **`rental.sms`** → append-only insert into the inbox; OTP extracted locally
  from `full_sms` (no pre-extracted code upstream). Duplicate delivery →
  `200 {received:true, duplicate:true}`. Unknown rental code → `200` + log.
  Rental events WITHOUT an event id → `400` (fail closed).
- **`rental.expiring`** (48h/24h) → sets `reminderSent48h`/`reminderSent24h`;
  at most ONE email per flag (atomic transition gates it). Never charges.
- **`rental.auto_extend`** → **charges NOTHING**; flags `needsReconcile` +
  Sentry alert (auto-extend stays off upstream by default).

## 9. Worker behavior (`poll-rentals`, 10s tick)

- Retries stuck `pending` purchases with the SAME idempotency key (stops at
  the 24h upstream window → `needs_reconcile` + Sentry).
- Reconciles timed-out extensions (capture vs release via `/rental/info`).
- Polls messages for active rentals (≥3s per rental, adapter-enforced).
- Marks past-expiry actives `expired` — **no wallet movement**.
- Fires missed 48h/24h reminders once (skips rentals shorter than 2× lead
  time, same rule as upstream).

---

## 10. Documented default decisions

1. **SMSPool-only launch.** `rentals.upstream_provider` defaults to
   `"smspool"`; a second provider (HeroSMS "Full rent" backup) slots in later
   without schema changes. Customer surfaces never show the provider.
2. **30-day PII retention.** `phone_number` + `rental_messages.raw_sms` are
   stored; the purge/mask job is OUT OF SCOPE for Phase 4b (TODO in
   `0012_rentals.sql`).
3. **Auto-extend never charges.** Flag + Sentry alert only.
4. **No Turnstile on rental purchase** — session + per-user/IP rate limits
   only (matches `/api/orders`; add Turnstile later if abuse appears).
5. **Idempotency replay window 24h** — matches SMSPool's upstream
   `Idempotent-Replay` window. Local replays always return the original row;
   workers stop retrying a key after 24h (a later retry could buy twice).
6. **Extension totals live on the rental row** (`extended_days`,
   `extension_charged_kobo`); each extension's hold/capture is auditable via
   `ledger_entries` (`reference_type = "rental"`). The purchase pricing
   snapshot columns are immutable.
7. **Expiry never refunds.** `expired` is terminal; refunds exist only for
   pre-activation failure (auto-release) and the `user_canceled` path.

## 11. Frontend polling guidance (`/rentals` UI)

- **List/detail:** refetch on focus + every ~30s while any rental is
  `pending` or `needsReconcile`.
- **Messages:** while a rental is `active`, poll
  `GET /api/rentals/[id]/messages?order=desc&limit=50` every **5–10s**
  (cheap DB read; no upstream cost). Stop when the rental leaves `active`.
- **Countdown:** compute from `expiresAt` client-side; the worker marks
  `expired` within ~10s of it passing.
- **Reminders:** the backend emails 48h/24h before expiry (flags
  `reminderSent48h/24h`); mirror them as in-app banners from the detail
  payload when you expose them.
- **Cancel button:** enable from `canCancel`; when false, surface
  `cancelReason` in human words.
- **Extend button:** enable from `canExtend` only.
- **202/`pendingReconcile` responses:** show "Confirming with provider…" and
  keep polling detail — do NOT show success or failure.
## 12. Data retention (30-day PII TTL)

The worker's `retention-purge` loop (runs at startup, then every 24h) enforces
the documented 30-day PII retention window:

- **`rental_messages` — DELETED at 30 days.** Message rows (`raw_sms` +
  extracted `otp_code`) are PII with no audit value once the OTP is spent.
  This is a deliberate, documented override of the table's append-only
  convention — the convention protects ledger/audit integrity, not transient
  OTP carrier data.
- **`rentals.phone_number` — NULLed at 30 days.** The row itself (including
  all financial/pricing snapshot columns) is kept; only the phone-number PII
  is purged. `upstream_order_id` (the SMSPool rental code) is retained, so
  support can still correlate with the provider if ever needed.
- **`orders` (same job, same TTL):** `phone_number`/`otp_code` are NULLed at
  30 days for terminal orders only (`received`/`captured`/`released`/
  `refunded`/`expired`/`cancelled`) — in-flight (`pending`/`canceling`) and
  `needs_reconcile` orders are never touched, since support may need them.

All three statements are idempotent and re-runnable. Heartbeat loop name:
`retention-purge` (visible in `GET /api/overwatch/health`).
