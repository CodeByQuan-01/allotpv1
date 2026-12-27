```
## 4. Provider Adapters & Critical Gotchas

Every provider sits behind `OtpProvider` or `SmmProvider` interfaces with a `10s` timeout, Zod response validation, and feature flag `PROVIDER_MODE_<NAME>=mock|live_test|live`. All OTP providers stay active simultaneously in a 3-tier waterfall (OTP-A -> OTP-B -> OTP-C, strictly pre-dispatch only); both SMM providers stay active simultaneously.
**Feature Flag States & Rollout Meaning**
- `PROVIDER_MODE_<NAME>=mock` (flag not yet on for real traffic): Adapter routes to local `mocks/*` containers; zero real USD spent, no production provider calls.
- `PROVIDER_MODE_<NAME>=live_test`: Adapter hits the real provider API only for controlled admin/small-budget verification tests (not exposed to general customer traffic).
- `PROVIDER_MODE_<NAME>=live`: Adapter serves live customer orders inside its waterfall/routing tier.
- Optional env/Overwatch flags (e.g., `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, HeroSMS `getRentNumber` rental backup, SMSPool `order.status` webhook handling, `PROVIDER_MODE_TEMPMAIL=mock`): "Not yet on" means the adapter/branch is scaffolded behind a guard so it stays inactive and hidden from users until verified, funded, and flipped on—zero code refactor needed later.
### HeroSMS (OTP-A, Primary)

* Base URL: `https://hero-sms.com/stubs/handler_api.php` (SMS-Activate compatible).
* Auth: `api_key=<HEROSMS_API_KEY>` with `action=getBalance`, `getNumberV2`, `getStatusV2`, `setStatus`.
* One-time OTPs are recommended 1st choice (OTP-A). Does NOT offer temporary emails/mails—HeroSMS focuses purely on virtual phone numbers (unlike the discontinued SMS-Activate, which shut down Dec 22, 2025).
* Quirk: Validate response shape with Zod—never assume 200 OK means JSON (gateway errors can return plain-text strings). Cancel via `status=8` before code arrival.
* Webhook (configured in HeroSMS dashboard) + `getStatusV2` polling fallback; always return `200 OK` fast.
* Currency & funding: USD balance topped up manually via crypto (no automated bank/Paystack auto-refill API).

### Tiger SMS (OTP-B, Secondary)

* Base URL: `https://api.tiger-sms.com/stubs/handler_api.php` (GET/POST, `api_key=<TIGERSMS_API_KEY>`).
* Quirk: V1 endpoints return plain-text tokens (`ACCESS_NUMBER:<id>:<phone>`, `NO_NUMBERS`, `NO_BALANCE`, `EARLY_CANCEL_DENIED`, `STATUS_WAIT_CODE`), never JSON. Parse raw text first (or use `setStatusV2` for JSON status updates).
* Always send a numeric country code (`country=any` returns `BAD_COUNTRY`). Supports `maxPrice` and `providerIds`/`exceptProviderIds`.
* Configure webhook in Tiger SMS cabinet for instant delivery; use `getStatus` polling (every few seconds) as fallback.

### SMSPool (OTP-C, Tertiary) — Cross-Referenced vs. OpenAPI 3.0.3 Spec (`v1.0`)

* **Base URL & Spec Note:** Native REST API at `https://api.smspool.net` (`application/x-www-form-urlencoded` POST, GET query params, or `application/json` body; query/form values override JSON on collision). Note: The official OpenAPI 3.0.3 spec (`api-1_2.json`) covers the native REST API only—it does not list the legacy `/stubs/handler_api` shim. Always use the native REST API.
* **Auth & Key Scoping:** Send Authorization: Bearer <SMSPOOL_API_KEY> (never in the URL; key in POST body also works). Create least-privilege keys under smspool.net/my/api_key: use Orders scope for runtime ordering/cancelling/resending and Read only for monitoring/dev checks. Do NOT give the app runtime a Full access key (only needed for /request/address crypto deposit address generation). Respect IP allowlists and Article 11 of smspool.net/tos#api (sanctions/geographic restrictions, reseller end-user requirements, key safekeeping; block Iran, North Korea, Myanmar; strict white-label). Enforce geo-blocking for Iran (IR), North Korea (KP), and Myanmar (MM) via Cloudflare CF-IPCountry header (Article 11 compliance).
* **Health Check:** `GET /up` (no auth) returns `200 {"status":"ok","db":true,"cache":true}` or `503 {"status":"degraded",...}`.
* **Quirk — Mixed HTTP 200 Failures & Typed Errors:** Older/certain endpoints (e.g., `/request/auto_country` no-stock, `/request/address`, `/sms/archive`, `/sms/unarchive`, `/rental/service_price`, `/preorder/cancel`) still return **HTTP 200** with `{ "success": 0, "message": "..." }` (and hosted-checkout methods on `/request/address` omit `success`/`address` entirely and return `create_..._form: 1`). Never trust `res.ok` alone—check BOTH `!res.ok` AND `data.success === 0` (when present). Where `type` is returned, **switch on `type`, never on `message` text**:
  * `MISSING_PARAMETER` (400), `INVALID_PARAMETER` (varies), `INVALID_POOL` (400 on `/purchase/sms` unknown pool name), `INVALID_KEY` (401 malformed / 403 unknown or revoked), `API_KEY_SCOPE` (403 wrong scope or IP), `RATE_LIMITED` (429 — wait `Retry-After` seconds), `IDEMPOTENCY_IN_PROGRESS` (409 — retry shortly).
  * `/purchase/sms` 422 errors add: `OUT_OF_STOCK`, `PRICE_NOT_FOUND` (nothing below `max_price`), `BALANCE_ERROR`. (Older errors may omit `type`.)
* **Idempotent Purchases (Mandatory):** Send `Idempotency-Key` header (or `idempotency_key` param; 1–128 printable ASCII chars, e.g. order UUID) on `/purchase/sms` and `/purchase/rental`. Retries within **24 hours** return the original response with header `Idempotent-Replay: true` without buying twice; concurrent repeats return `409 IDEMPOTENCY_IN_PROGRESS`. Requests returning `success: 0` do **not** consume the key and can be safely retried.
* **Ordering (`POST /purchase/sms`):**
  * **Always send `response=v2`** (except when `create_token=1`, which ignores it) so every response uses one uniform shape: `{ success, orders, failed, message }` (+ `auto_country` when `auto_country=1`). Without `response=v2`, shape changes across single, multi, and partial-failure responses.
  * Read integer `cost_in_cents` from each order object (alongside string `cost`) to avoid float conversion bugs.
  * Key params: `country` (optional if `auto_country=1`), `service` (required), `pool` (optional ID/name; omit/`""`/`0` for any pool), `max_price`, `pricing_option` (`0` cheapest, `1` highest success rate), `quantity` (`1`–`20` whole number), `areacode` + `exclude=1`, `activation_type` (`SMS`, `VOICE`, `FLASH`), `carrier` (`1` or `2`, Foxtrot US only).
  * **`auto_country` IP bias:** `/purchase/sms` (`auto_country=1`) and `POST /request/auto_country` add a score bonus matching the requesting server's IP country—an East US Azure VM will bias toward US numbers. Prefer explicit `country` selection from AllOTP's catalog/routing.
* **Cancelling (`POST /sms/cancel`) — Critical Trap:** Both a refunded cancel AND a late cancel on an order that already received its SMS return **HTTP 200 with `success: 1`**. Always inspect `action`:
  * `action: "refunded"` → cancelled and refunded.
  * `action: "archived"` → code had already arrived; **NO refund** issued (order was only archived).

  * Supports comma-separated orderids (returns per-order results). Retry 400 "Your order cannot be cancelled yet" on a 15s / 30s / 60s delayed backoff (never fail permanently). Never automate /sms/cancel_all (it cancels every active order on the account).
* **Resends, Activation & Missed SMS:**
  * Always call `POST /sms/check_resend` before `/sms/resend` to inspect `resends`, `resendCost` (some pools charge per resend), and `expires_in_hour`.
  * `POST /sms/activate` and `POST /sms/reactivate` make orders **ineligible for refunds** (and `/sms/activate` can be pool-restricted, e.g. pool 7).
  * `POST /sms/missed` (Foxtrot only; default limit 100, max 500) returns uncompleted messages (`url`, `code`, `email`, `message`, `timestamp`) for Overwatch/support diagnostics.
* **Catalog, Stock & Pricing Caching:**
  * `POST /sms/stock`: API key optional (`20` req/min/IP unauth vs. `200` req/min auth).
  * `POST /sms/all_stock` (rebuilt every 1 min) and `POST /request/pricing` (unfiltered ~20 MB, rebuilt every 1 hr): always filter or send `If-None-Match` / `If-Modified-Since` to receive `304 Not Modified`.
  * `POST /request/balance` returns `{ "balance": "5.00" }` (USD string, parse to integer cents cleanly—never float).
* **Failed-Order Pauses:** 150 fails / 5 min -> 5-min pause; <10% success rate -> up to 6-hr pause.
* **Out-of-Scope / Caution Endpoints (Keep Off in v1):** `POST /carrier/paid_lookup` costs **$0.01/call** (refunded with `refunded: true` on `success: false`). `/preorder/*` (bidding), `/business/*`, `/voucher/*`, and `/request/address` are excluded from AllOTP v1 runtime. SMSPool also exposes an MCP server (`https://api.smspool.net/mcp`, Streamable HTTP) for AI tools—never connect production/Full-access keys to it (use a **Read only** key if ever used in dev).

### SMM Panels (`SMM-A`: JustAnotherPanel / JAP, `SMM-B`: MoreThanPanel) — Locked-In v2 Spec

* **Endpoints & Auth (Doppler Secrets + Flags):**
  * **`SMM-A` (Primary):** JustAnotherPanel (JAP) — `POST https://justanotherpanel.com/api/v2` (`JAP_API_KEY`, `PROVIDER_MODE_JAP=mock|live_test|live`).
  * **`SMM-B` (Secondary / Backup):** MoreThanPanel — `POST https://morethanpanel.com/api/v2` (`MORETHANPANEL_API_KEY`, `PROVIDER_MODE_MORETHANPANEL=mock|live_test|live`).
  * **Protocol:** Single `POST /api/v2` endpoint (`Content-Type: application/x-www-form-urlencoded`) sending `key` and `action` (`services`, `add`, `status`, `refill`, `refill_status`, `cancel`, `balance`) in the POST body; JSON responses. No header auth, OAuth, refresh tokens, webhooks, `Idempotency-Key`, or sandbox/test mode on either panel (dev uses `mocks/smm-v2/`; `live_test` uses minimum allowed order quantity).
  * **TLS Security Rule:** **Do NOT** copy JAP's PHP sample settings (`CURLOPT_SSL_VERIFYPEER = 0`, `CURLOPT_SSL_VERIFYHOST = 0`, or fake IE 5.01 User-Agent). Keep strict TLS verification enabled in Node/`fetch`.
  * **Service ID Mapping & Curation:** Numeric `service` IDs do **not** match between JAP and MoreThanPanel—store explicit per-provider ID mappings in Postgres. Curate a tested allowlist of `Default` services in Overwatch rather than exposing raw panel catalogs blindly. Note: Regenerating an API key on either panel immediately invalidates the old key.
* **Customer-facing labels:** Display `Option A — Standard` for JAP (`SMM-A`) and `Option B — Backup` for MoreThanPanel (`SMM-B`).
* **Precision & Money Math (Micro-USD Scale — Mandatory):**

  * Both panels return 5-decimal USD strings (balance: "100.84292", charge: "0.27819", "1.44219") and quote rate per 1,000 units ("0.90", "8"). Store SMM USD costs in micro-USD (1e6 integer scale)—never 2-decimal cents or floats—using integer math: order_cost_micro_usd = ceil((rate_micro_usd * quantity) / 1000) (use BigInt). Convert to kobo using pure BigInt integer division helpers — NEVER call Math.ceil / Math.floor on a BigInt (throws TypeError): divCeil(a, b) = (a + b - 1n) / b for charges/cost guards, and divFloor(a, b) = a / b for refunds. Always assert currency === "USD" on balance and status responses.
* **Zod Mixed-Type & Batch Shape Quirks (Identical Across JAP & MoreThanPanel):**
  * `action=services`: `service` is a **number**, while `rate`, `min`, and `max` are **strings**; `refill` and `cancel` are booleans. Neither sample exposes `dripfeed` or structured `refill_days` fields.
  * `action=status` (single `order`): `start_count`, `remains`, and `charge` are **strings**.
  * `action=refill`: **single** (`order`) returns `{ "refill": "1" }` (**string**), whereas **multiple** (`orders`) returns `[{ "order": 1, "refill": 1 }]` (**number**) or `{ "order": 3, "refill": { "error": "..." } }` (**object**). Parse with explicit Zod unions/coercions.
  * **Batch Cap (100 IDs max)** & response containers:
    * `action=status` with `orders=ID1,ID2,...` (up to 100) returns an **object keyed by string order ID** (e.g., `{"1": {...}, "10": {"error": "Incorrect order ID"}}`), **not** an array.
    * `action=refill` (`orders=`), `action=refill_status` (`refills=`), and `action=cancel` (`orders=`) accept up to 100 comma-separated IDs and return **arrays** with inline per-item `{ "error": "..." }` objects. Parse per-item so one invalid ID never aborts the whole batch.
* **Error Handling (Mixed HTTP Statuses — Critical):**
  * Inspect **both** HTTP status and JSON body (`data.error`). Per MoreThanPanel's error contract (mirrored across v2):
    * `401`: `Invalid API key` (missing, wrong, or regenerated)
    * `404`: `Incorrect request` (missing/unknown `action`)
    * `200` with `{ "error": "..." }`: `Incorrect request` (missing required param), `Incorrect order ID`, `Incorrect service ID` (triggers cached service refresh), `Quantity less than minimal N`, `Quantity more than maximum N`, `Not enough funds on balance`.
  * Validation returns **one** error at a time in order: **service ID → quantity range → balance**.
* **Service Types, Drip-Feed & Pre-Order Checks:**
  * Restrict v1 strictly to `type === "Default"`. Hide/reject non-`Default` types (JAP lists 16 types including `Package`, `SEO`, `Custom Comments`, 5 `Mentions` variants, `Custom Comments Package`, `Comment Likes`, `Poll`, `Comment Replies`, `Invites from Groups`, `Subscriptions`, `Web Traffic`; MoreThanPanel lists 8 `add` schemas including `Usernames List`, `Hashtag`, `Scrape Followers`, `Comments by Username`, `Poll Answers`).
  * **Disable drip-feed (`runs`, `interval`) in v1:** On both panels, `quantity` is per-run size, so total delivery and charge multiply by `quantity * runs`.
  * **Strict Link & Overlap Validation:** Neither panel strictly validates target links (invalid strings can be accepted and charged). Validate strict `https://` + platform-specific URL patterns and reject duplicate active orders on the **same normalized URL + metric** (overlapping orders are non-refundable).
* **Status Enum, Polling & Rate Limits (No Webhooks):**
  * Map the 6-value lifecycle: `Pending`, `In progress`, `Processing`, `Completed`, `Partial`, **`Canceled`** (American spelling, single `l`).
  * Per MoreThanPanel's Sept 4, 2026 rate-limit guidance (no published headers/limits; concurrency degrades latency more than volume): send requests **sequentially** where practical, batch up to **100** IDs inside `poll-smm`, space polling batches **~1 second apart**, keep concurrent in-flight requests in **single digits**, stop polling immediately on final states (`Completed`, `Partial`, `Canceled`), and back off on stagnant orders.
* **Cancel & Refill Quirks:**
  * Both panels only document **plural `orders=`** on `action=cancel` (up to 100 IDs; pass a 1-item list to cancel one order). Returning `cancel: 1` only means the **cancel request was accepted**, not refunded—keep polling `action=status` until it settles as `Canceled` (full refund) or `Partial` (refund `remains`).
  * Wire user-facing **Refill** button only where `refill === true` (`action=refill` + batch `refill_status`).
* **Partial Refund Math (Integer Kobo Only):**
refund_kobo = (BigInt(remains) * BigInt(charged_kobo)) / BigInt(quantity) (floor integer division; verify 0 <= remains <= quantity).
* **No Failover After Dispatch / Timeout & Funding Discipline:**
  * **Never fail over** to `SMM-B` once an upstream order ID is returned OR after a mid-flight timeout on `action=add` (no idempotency key—mark `needs_reconcile` instead). Pre-dispatch failovers (`SMM-A` → `SMM-B`) are allowed only on pre-flight balance cutoff, circuit breaker `cooldown`, or explicit pre-order refusal (e.g., `Incorrect service ID` / `Not enough funds on balance`), subject to the 85% cost guard.
  * JAP's terms prohibit refunding deposited panel balance back to your payment method (unfulfilled/partial orders return to panel balance only). Keep balances lean on both panels via the 5-day / 1–2-day runway alerts.

### Bachs (NGN Payments) — Locked-In Contract (`docs.bachs.io`)

* **Base URLs & Auth:** Sandbox `https://sandbox-api.bachs.io` (`sk_sandbox_...`), Live `https://api.bachs.io` (`sk_live_...`). Create sessions via `POST /v1/checkout-sessions` with `Authorization: Bearer <BACHS_SECRET_KEY>`, `Idempotency-Key` set to `deposit.id`, and server-computed `pricing: { currency: "NGN", amount: "25000.00" }`. Always pass `payment_method_types: ["NGN_BANK_TRANSFER", "NGN_OPAY"]` and `expires_in_minutes: 30` (matching the 30-min dynamic bank-transfer account window) so hosted checkouts accept **NGN bank transfer and Pay with OPay ONLY** — never `NGN_CARD`, `USD_CARD`, crypto, or mobile money. Also disable cards and unwanted corridors in **Bachs Settings > Checkouts** (defense in depth). Remember: Bachs issues **one permanent virtual account per business account per currency** (not unique per customer), so do NOT use static virtual accounts for multi-user auto-matching — use hosted `NGN_BANK_TRANSFER` checkout (unique 30-min account per payment carrying `checkout_id`/`reference`) and `NGN_OPAY` (Pay with OPay, non-refundable, matches AllOTP's non-withdrawable wallet rule).
* **Signature Verification (Critical — Rotation Safe):** Verify **`X-Bachs-Signature-V2`** (`t=<timestamp>,v1=<hex_sig>`, HMAC-SHA256 hex digest of `"<timestamp>.<rawBody>"`, 300s replay tolerance) against the **raw body** (`await req.text()`) before parsing JSON. Split comma-separated entries and accept if **any** `v1=` matches (Bachs emits multiple `v1=` signatures during 24-hour secret rotation).
* **Events, Idempotency & Zod Rule:** Subscribe to `collection.succeeded` (fulfill deposits), `collection.underpaid` (credit exact received amount and notify user plainly), `collection.failed`, `checkout.expired`, and `checkout.completed` (always verify `payment_status` and match expected amount/currency). Deduplicate deliveries on envelope **`event.id` (`evt_...`)** — not solely `deposit.id` — and compare `created_at` before overwriting state (out-of-order deliveries occur). **Do NOT use Zod `.strict()`** on Bachs payloads (Bachs forbids rejecting unknown fields).
* **HTTP Status & Retry Schedule:** Return `2xx` within **10 seconds**; return `400` only for invalid signatures; return **`5xx` on DB/processing errors** so Bachs retries (do NOT swallow DB failures as `200`). Retries run up to 5 times (~1m, 5m, 15m, 1h; `3xx` redirects are not followed; disabled after 72h of failures). Never trust browser redirects—only verified webhooks or `reconcile-deposits` credit wallets.

* **Deposit Fees & Transfer-Only Policy (Locked In — Customer Pays Fee):**

  * **No cards in v1:** `NGN_CARD` and `USD_CARD` are **excluded** (avoids $15 card dispute fees / $29 early warnings and keeps fees at 1.5%).

  * **Customer pays deposit fees (owner decision — overrides the old merchant-absorbs default):** Bachs account `fee_preference = "customer_pays"` — "the fee is added on top of the amount the customer pays, so you settle the full amount." Customers who deposit ₦2,000 **pay ₦2,030 at checkout** (₦2,000 + 1.5% fee shown as a line item) and receive **₦2,000** in their AllOTP wallet; the 1.5% processing fee is borne by the customer, NOT netted out of AllOTP's proceeds. This is an **account-level Bachs setting** (Dashboard > Settings > Checkouts, or `PATCH /v1/accounts/checkout/settings`) — the checkout-session API has no per-request fee field. Verify with `getCheckoutSettings()` before going live. Enforce a **₦1,000 minimum deposit** (well above corridor minimums: ₦100 for `NGN_BANK_TRANSFER`, ₦200 for `NGN_OPAY`).

  * **Published Bachs NGN transfer rates (Dec 2026):** `NGN_BANK_TRANSFER` (bank transfer at checkout): **1.5%**, capped at **₦2,000** (above ₦133,333.33). `NGN_OPAY` (Pay with OPay): **1.5%**, capped at **₦2,000** (above ₦133,333.33; cannot be refunded). NGN payout to your bank: **₦50 flat** per payout (batch withdrawals to keep overhead tiny). *(Reference only: static single business Virtual Account is 1% capped at ₦300 above ₦30,000; not used for automatic per-user wallet matching.)*

  * **Read actual fees from webhook (never hardcode %):** Read the actual fee returned on the payment object / `collection.succeeded` webhook payload (`fees.amount` on the payment object, `fee` on lists; decimal strings like "29.00" → integer kobo ×100). Credit the full BASE deposit amount as the user's `deposit` ledger row, and record the reported fee separately in `gateway_fee_kobo` for tracking. Because the fee is **customer-borne** (`fee_preference = customer_pays`), do **NOT** subtract `gateway_fee_kobo` from **Realized Withdrawable Net Profit** — AllOTP settles the full base amount. Only **payout fees** (₦50 flat per NGN payout) are subtracted from Realized Withdrawable Net Profit in Overwatch. The fee-gap tracking on the Solvency card now reflects the customer-paid fee (₦2,030 collected vs ₦2,000 settled to AllOTP), not a merchant cost.
* **Local Sandbox Testing (No Azure VM Needed):** Run `bachs listen --forward-to localhost:3000/api/webhooks/bachs --events collection.succeeded,collection.failed,collection.underpaid` (generates a live session `whsec_...`) and `bachs trigger collection.succeeded`. *(Forwarding sessions drop failed deliveries instead of retrying them.)*

### Long-Term Number Rentals (`RentProvider` Interface)

* Support multi-day / extended number rentals alongside one-time OTPs so customers can receive **multiple SMS messages** on the same number over a rental window (e.g., 1–30+ days).
* **SMSPool (`OTP-C`, Primary Rental Provider):** All long-term number rentals route to SMSPool by default via:
  * **Catalog & Pricing:** `POST /rental/retrieve_all` (required `type`: `0` non-extendable, `1` extendable). Check `single_service` / `single_service_extend` (JSON strings when single-service, `null` otherwise). Use `POST /rental/retrieve_services`, `POST /rental/retrieve_pricing` (returns `pricing` and `extend` maps), `POST /rental/service_price` (watch for HTTP 200 `success: 0` errors!), and `POST /rental/stock` (`id`, `days`, optional `service_id`).
  * **Purchasing:** `POST /purchase/rental` (`id`, `days`, optional `service_id`, `create_token`, `city`, `state`, `zipcode`) with mandatory `Idempotency-Key` header.
  * **Active State, History & Caching:** `POST /rental/retrieve` (active rentals), `POST /rental/retrieve_history` (all non-refunded rentals including expired), `POST /rental/history` (action audit log), `POST /rental/info` (single rental). **`/rental/retrieve_messages` and `/rental/retrieve_status` are cached for 3 seconds per rental**—never poll faster than every 3s.
  * **Incoming SMS Webhooks:** Signed `rental.sms` webhook (`event`, `event_id`, `phonenumber`, `rental_code`, `full_sms`, `timestamp`, `unix_timestamp`) verified via `X-SMSPool-Signature` and deduped via `X-SMSPool-Event-Id`. **Note:** `rental.sms` provides `full_sms` only (no pre-extracted `code` field)—run AllOTP's OTP regex locally to surface a copyable code chip alongside the raw SMS. Always store messages in append-only `rental_messages` (never overwrite a single `otp_code` column).
  * **Port Reset:** `POST /rental/reset` resets the carrier port (wait up to 3 min for incoming messages); returns `400` if the rental type does not support resets (optional Overwatch support tool).
* **HeroSMS (`OTP-A`, Optional Rental Backup — Full Rent):** Added long-term rentals in late 2026 via SMS-Activate-compatible `action=getRentNumber` (listed as "Full rent" in catalog). Only used as fallback if verified against `hero-sms.com/api` and enabled in Overwatch.
* **Tiger SMS (`OTP-B`):** One-time temporary activations only (no long-term rental API). **Exclude `OTP-B` from rental routing.**
* **Ledger & Billing Rules for Rentals:**
  * Use integer kobo (`bigint`) with `hold` → `capture` immediately once the upstream rental number is provisioned and active.
  * **Per-Product Refund Metadata (Mandatory):** Persist `is_refundable` (`0`/`1`), `refund_within` (hours after purchase; `0` if non-refundable), and `refund_min_days` (minimum duration eligible; `0` if no floor/never) from `POST /rental/retrieve_all`. Short-duration rentals below `refund_min_days` (e.g., 1/3/7/15-day options when `refund_min_days` is `28`) are **never refundable** even with zero SMS received.
  * Refunds apply **only** if provisioning fails pre-activation (`provider_error` / `out_of_stock` / `price_guard_exceeded`) or via `POST /rental/refund` when `is_refundable === 1`, `days >= refund_min_days`, within `refund_within` hours of purchase, AND zero SMS received (`user_canceled`). Otherwise rentals are **non-refundable**.

  * Extensions & Auto-Extend: Prepaid, explicit user action only via POST /rental/extend (rental_code, days) — show the Extend button only when type === 1 and extend pricing exists. Keep SMSPool's POST /rental/auto_extend off by default so no number renews silently without a fresh user balance check + SELECT ... FOR UPDATE transaction. Use rental.expiring webhooks (48h / 24h reminders) to drive AllOTP renewal notices. Deliver rental.expiring (48h / 24h) renewal notices via in-app banner/badge + email (email verified). Re-price every extension at extension time using the live `effective_fx_micro_ngn` and active `pricing_rules` tier row (`standard` or `premium`)—never reuse the original purchase snapshot.
* **UI & Statuses (`/orders` / `/rentals`):** Display countdown to `expires_at`, full chronological SMS inbox (polled from our DB, never upstream), anonymized tier label (`Option A — Extended Rental` for SMSPool, `Option B — Standard Rental` for HeroSMS backup if enabled), and an optional **Extend** button only where the upstream provider supports renewal.

### Temporary / Disposable Emails (`EmailOtpProvider` — Post-v1 / Future)

* **Provider check (Dec 2026):** **HeroSMS does NOT offer temporary emails or ready-made mail accounts** (it offers virtual phone numbers only; the old SMS-Activate closed Dec 22, 2025). **SMSPool** and **Tiger SMS** likewise do not offer disposable email APIs.
* To sell temporary/disposable emails on AllOTP, integrate a dedicated temp-mail API provider behind a separate `EmailOtpProvider` interface (e.g., MailSlurp, Temp-Mail.io, EmailOnDeck, `mail.tm`, or a self-hosted catch-all domain), storing received emails in an append-only `email_messages` table with automatic OTP regex extraction and expiry TTL.
* Keep `PROVIDER_MODE_TEMPMAIL=mock` until a specific email provider is chosen and funded.

### Guaranteed Auto-Refund `reason_code`s

Every `release` / `refund` ledger entry must store one of:
`no_sms_received`, `otp_expired`, `user_canceled`, `provider_error`, `out_of_stock`, `price_guard_exceeded`, `smm_canceled`, `smm_partial`, `admin_manual_refund`.

