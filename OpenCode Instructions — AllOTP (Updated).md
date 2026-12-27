# **AGENTS.md — AllOTP Build Rules & Architecture Contract**

You are building **AllOTP** (`allotp`), a prepaid-wallet marketplace for Nigerian customers selling temporary SMS/OTP verification numbers and social media growth (SMM) services, with Overwatch as the private, role-restricted, mandatory-2FA admin console.

Read this entire file before writing or modifying any code. Every rule below is mandatory.

# **1\. Non-Negotiable Architecture Rules**

* **The ledger is the single source of truth.**  
  * Store all money as **integer kobo (`bigint`)**. **Never use floats** for money, prices, refunds, or balances.  
  * `ledger_entries` is **append-only**. Never `UPDATE` or `DELETE` a row—fix mistakes with a reversing entry.  
  * Entry types: `deposit`, `hold`, `capture`, `release`, `refund`, `adjustment`.  
  * Purchase flow: **`hold`** on order creation → **`capture`** on delivery → **`release` / `refund`** on failure, expiry, cancel, or partial delivery.  
  * Balance check \+ debit **must** execute in a single Postgres transaction with a **row lock** (`SELECT ... FOR UPDATE`) so concurrent clicks cannot double-spend.  
  * Every wallet refund goes **strictly to the non-withdrawable wallet**, never back to card/bank.  
* **Exact-once processing.**  
  * Every external event (Bachs webhook by event.id `evt_...`, HeroSMS webhook, Tiger SMS webhook, SMSPool webhook by `X-SMSPool-Event-Id`, order creation request) must have a `UNIQUE` idempotency key in Postgres. Duplicate already-processed webhooks return `200 OK` immediately and do nothing; on DB or internal processing errors, return HTTP 5xx so the provider retries (never swallow failures as 200).  
* **Database-mediated access only.**  
  * Browsers/customers **only ever poll our database**, never upstream providers. Never expose provider names (`HeroSMS`, `Tiger SMS`, `SMSPool`, `JustAnotherPanel/JAP`, `MoreThanPanel`) or USD upstream costs to customers. Use anonymized labels (`Option A — Standard`, `Option B — Backup`, `Option C — High Success`). SMM anonymized customer-facing labels: Option A — Standard, Option B — Backup (internal mapping only: Option A \= JAP, Option B \= MoreThanPanel — NEVER display provider names to customers).

# **2\. Locked-In Infrastructure & Tooling (Zero Extra Subscriptions)**

* **Build-phase hostname:** `https://allotp.codebyquan.me` (temporary subdomain for dev/testing; swap to dedicated domain from Name.com at public launch).  
* **Hosting (Dev/Staging):** One **Azure for Students**`Standard_B1ms` Linux VM (1 vCPU, 2 GB RAM \+ 2 GB swap, East US, auto-shutdown enabled overnight, deallocate when idle). **No Dokploy** — plain **Docker Compose**. *(Note: Phases 1–5 run 100% locally / in GitHub Codespaces using `docker compose up` \+ Bachs CLI webhook forwarding — Azure VM is NOT required until public HTTPS webhooks and staging.)*  
* **CI/CD:** **GitHub Actions** builds Docker images (`web`, `worker`, `migrate`) and pushes to **GHCR (`ghcr.io`)**. The Azure VM never compiles Next.js; it only runs `docker compose pull`, `docker compose run --rm migrate`, and `docker compose up -d --remove-orphans`. *(Do not use Watchtower—it is archived.)*  
* **Ingress:** **Cloudflare Named Tunnel** (`cloudflared` version **`2026.10.2` or newer**) mapping `allotp.codebyquan.me` → `http://web:3000`. Zero open inbound ports.  
* **Dev Environment:** **GitHub Codespaces** (primary, protects against laptop battery outages).  
* **Secrets:** **Doppler** (Team Student Plan) synced to Codespaces, GitHub Actions, and Azure. Never commit `.env` files.  
* **Passwords / Credentials:** **1Password** (2-yr Student).  
* **SSH:** **Termius** (Pro Student).  
* **Backups (No Microsoft 365):** Nightly `pg_dump` compressed and encrypted with **GPG** (locked in; do not use `age`), uploaded off-machine to **Cloudflare R2** (locked in: 10 GB-month free, 1M Class A, 10M Class B, \$0 egress so monthly restore drills cost \$0; paid Standard overage moves to \$0.0185/GB-month on Jan 1, 2027\) via `rclone`. Never rely solely on local VM disk.  
* **Error & Cron Monitoring:** **Sentry Education Plan** (50K errors, 100K transactions, 1 GB attachments, 500 replays, 1 cron monitor on `reconcile-otp`). Scrub PII, API keys, webhook secrets, OTP codes, and phone numbers in `beforeSend`. At staging/launch, pair with **Honeybadger** (1 yr Student) for `/api/health` uptime \+ extra worker cron checks.  
* **Alerts:** Two-tier Notifier interface dispatching to **WhatsApp Cloud API** (free test number in dev) \+ **Telegram Bot** (guaranteed free backup \+ Daily 8:00 AM WAT digest):  
  * `WARNING`: Provider runway `< 5 days` (repeats every 12h, Redis-deduped).  
  * `CRITICAL`: Provider runway `< 1–2 days` (repeats every 1–2h; auto-marks offers unavailable at floor).  
  * `INFO`: Balance recovered (clears cooldown).

# **3\. Repository Structure**

```
allotp/
├── AGENTS.md
├── docker-compose.yml # Local / Codespaces dev (db, redis, mailpit, mocks)
├── docker-compose.prod.yml # Azure VM / VPS (GHCR images + cloudflared 2026.10.2+)
├── .devcontainer/
│ └── devcontainer.json # GitHub Codespaces config
├── .github/workflows/
│ └── build.yml # Builds & pushes web, worker, migrate to GHCR
├── apps/
│ ├── web/ # Next.js App Router (Storefront + API + Overwatch)
│ └── worker/ # Node background jobs (reconcile, poll, alerts, backups)
├── packages/
│ ├── db/ # Drizzle schema, migrations, ledger helpers, invariant tests
│ └── providers/ # Strict typed adapters + Zod schemas
└── mocks/
├── herosms/ # Fake HeroSMS (/stubs/handler_api.php, V2 JSON + string errors)
├── tigersms/ # Fake Tiger SMS (/stubs/handler_api.php, V1 plain tokens)
├── smspool/ # Fake SMSPool (HTTP 200 success:0 + typed errors, response=v2, Idempotency-Key, action: refunded|archived, rental mocks)

├── bachs/ # Fake Bachs (POST /v1/checkout-sessions w/ payment_method_types transfer/OPay only, X-Bachs-Signature-V2, evt_... replay, underpaid, reported fee & bearer)
├── tempmail/ # Fake EmailOtpProvider (Phase 4c mock)
└── smm-v2/ # Fake SMM Panel v2 (JAP & MoreThanPanel POST /api/v2: HTTP 200 errors, 5-decimal USD strings, mixed Zod types, 100-ID batches, American "Canceled")
```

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

* **Deposit Fees & Transfer-Only Policy (Locked In — Merchant Absorbs Fees):**

  * **No cards in v1:** `NGN_CARD` and `USD_CARD` are **excluded** (avoids $15 card dispute fees / $29 early warnings and keeps fees at 1.5%).

  * **Merchant absorbs deposit fees (default Bachs mode):** Do **NOT** turn on customer-pays-fee at checkout. Customers who deposit ₦2,000 receive **₦2,000** in their AllOTP wallet (**₦0 deposit fee** shown at checkout); AllOTP absorbs the 1.5% processing fee out of order margins. Enforce a **₦1,000 minimum deposit** (well above corridor minimums: ₦100 for `NGN_BANK_TRANSFER`, ₦200 for `NGN_OPAY`).

  * **Published Bachs NGN transfer rates (Dec 2026):** `NGN_BANK_TRANSFER` (bank transfer at checkout): **1.5%**, capped at **₦2,000** (above ₦133,333.33). `NGN_OPAY` (Pay with OPay): **1.5%**, capped at **₦2,000** (above ₦133,333.33; cannot be refunded). NGN payout to your bank: **₦50 flat** per payout (batch withdrawals to keep overhead tiny). *(Reference only: static single business Virtual Account is 1% capped at ₦300 above ₦30,000; not used for automatic per-user wallet matching.)*

  * **Read actual fees from webhook (never hardcode %):** Read the actual fee and fee bearer returned on the payment object / `collection.succeeded` webhook payload (verify exact JSON field names against `docs.bachs.io/api-reference/payments/object` during Phase 3). Credit the full deposit amount as the user's `deposit` ledger row, record the reported fee separately in `gateway_fee_kobo`, and subtract `gateway_fee_kobo` + payout fees from **Realized Withdrawable Net Profit** in Overwatch. Track the temporary fee gap (e.g., ₦10,000 credited vs. ₦9,850 settled in Bachs) explicitly on the Solvency card.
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

## 4.5. Provider Balance Polling, Failover, Pricing & Race-Safety Rules

### Balance Polling & Pre-Flight Cutoff

* Poll upstream balances in `apps/worker` every **10 minutes** (HeroSMS `action=getBalance`, Tiger SMS `action=getBalance`, SMSPool `POST /request/balance`, SMM `POST /api/v2 action=balance`). Persist `{ provider, currency, balance_minor, fetched_at }` in Postgres + Redis.
* Treat any cached balance older than **30 minutes** as stale: alert `WARNING` and block new dispatches to that provider until refreshed (unless secondary is fresh).
* Pre-flight check (mandatory before dispatch): Verify cached_balance_minor >= order_upstream_cost_minor + safety_floor_minor. If insufficient, route pre-dispatch to the backup provider (OTP-A (HeroSMS) → OTP-B (Tiger SMS) → OTP-C (SMSPool), SMM-A → SMM-B) and log a failover audit event in Overwatch. Default starting safety_floor_minor: $2.00 (200 cents) per OTP provider and $3.00 (3_000_000 micro-USD) per SMM panel (adjustable in Overwatch).
* **No automated bank/wallet pulls:** Providers do not expose balance auto-refill APIs. Replenishment is manual via dashboard after Telegram/WhatsApp runway alerts.

### Circuit Breaker & Account-Wide Quotas

* If a provider returns **3 consecutive network errors, 5xx responses, or timeouts** on buy/`add`, mark it `cooldown` in Redis + Postgres for **10 minutes**; catalog sync hides its offers until a single half-open probe succeeds.

### Pricing, FX, Profit Markup & Cost Guard (Pure `BigInt` — Zero Floats)

* **Free Automated FX Feed Pipeline (Poll Every 6 Hours in `apps/worker`):**
  1. **Primary:** ExchangeRate-API Open Access — `GET https://open.er-api.com/v6/latest/USD` (free, no key, commercial use allowed; include a discreet attribution link `"Rates By Exchange Rate API"` on pages displaying FX-derived rates).
  2. **Fallback 1:** `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.min.json` (CC0, daily, no rate limits).
  3. **Fallback 2:** `https://latest.currency-api.pages.dev/v1/currencies/usd.min.json` (Cloudflare mirror; skip if unreachable or flagged).
  4. **Tertiary:** Frankfurter v2 (`https://api.frankfurter.dev`).
  * **Guardrails:** Reject any automated FX update that jumps **> ±15%** from the previous valid rate and fire a Telegram/WhatsApp alert. Freeze purchases (mark offers unavailable) if the FX rate timestamp is stale beyond **24 hours**. *(Do NOT use CurrencyFreaks free Open Rates — commercial use is prohibited.)*
* **Why Spread Matters (Nigeria Parallel-Market Gap):** Standard APIs track the official/NFEM rate (~₦1,393–₦1,403/$ in late Dec 2026), while parallel/BDC/USDT funding rates trade higher (~₦1,445–₦1,526/$). Always store `base_rate_micro_ngn`, `spread_bps` (default **`1200` bps = +12%** to cover parallel gap + P2P/network fees), and optional `manual_override_micro_ngn` in Overwatch:
  * `effective_fx_micro_ngn = manual_override_micro_ngn ?? divCeil(base_rate_micro_ngn * (10000n + BigInt(spread_bps)), 10000n)`
* **Exact `BigInt` Helpers & Scale (NEVER use `Math.ceil`/`Math.floor` on `BigInt`):**
  * `const divCeil = (a: bigint, b: bigint) => (a + b - 1n) / b;`
  * `const divFloor = (a: bigint, b: bigint) => a / b;`
  * With `cost_micro_usd` (`$1 = 1_000_000n`; for OTP cents multiply by `10_000n`) and `effective_fx_micro_ngn` (`₦1,500/$ = 1_500_000_000n`), **1 kobo = `10_000_000_000n` (`10n ** 10n`)**:
    `landed_cost_kobo = divCeil(cost_micro_usd * effective_fx_micro_ngn, 10_000_000_000n)`
* **Stacked Profit Markup Engine — Standard & Premium Tiers (Pure `BigInt`, FX Spread ≠ Profit):**
  FX spread only protects your break-even USD replacement cost. Profit stacks **both** a flat Naira fee and a percentage markup on every order so profit keeps growing past ₦500 on higher-value services without overpricing cheap orders:
  * `raw_retail_kobo = landed_cost_kobo + flat_fee_kobo + divCeil(landed_cost_kobo * BigInt(markup_bps), 10000n)`
  * `retail_kobo = divCeil(raw_retail_kobo, rounding_step_kobo) * rounding_step_kobo`

  * *(For SMM orders, compute `order_cost_micro_usd = divCeil(rate_micro_usd * BigInt(quantity), 1000n)`, convert to `landed_cost_kobo = divCeil(order_cost_micro_usd * effective_fx_micro_ngn, 10_000_000_000n)`, and apply `flat_fee_kobo` **once per order**, not per 1,000 units.)*
* **`pricing_rules` Table & Precedence (Postgres, Editable in Overwatch):**
  Store rules in `pricing_rules` (`id`, `category`, `tier`, `service_key` nullable, `country_code` nullable, `flat_fee_kobo`, `markup_bps`, `rounding_step_kobo`, `fixed_override_kobo` nullable, `is_active`, `updated_at`). Resolve price strictly in this order:

  1. **Service Override:** Exact match on `service_key` (+ optional `country_code`) — e.g., hero apps like US WhatsApp/Telegram or promo items (`fixed_override_kobo` allowed, still blocked if it fails the 83% cost guard).
  2. **Tier Rule (`standard` vs. `premium`):** Matches `(category, tier)` where `is_premium` / `tier = 'premium'` is flagged per service/pool in catalog curation (or auto-classified using the criteria below).
  3. **Category Default:** Fallback to `(category, 'standard')`.
* **Default Seeded Pricing Tiers (All Editable Live in Overwatch):**
  * **One-Time OTP — Standard (`otp` / `standard`):** `flat_fee_kobo = 40000n` (**₦400**), `markup_bps = 5000` (**+50%**), `rounding_step_kobo = 5000n` (round up to **₦50**). Used for general apps and non-priority pools (`$0.20` -> **₦900**, `$0.50` -> **₦1,600**, `$1.00` -> **₦2,750** at ₦1,560.62/$ effective FX).
  * **One-Time OTP — Premium (`otp` / `premium`):** `flat_fee_kobo = 70000n` (**₦700**), `markup_bps = 6000` (**+60%**), `rounding_step_kobo = 10000n` (round up to **₦100**). Used for high-demand/sensitive apps (**WhatsApp, Telegram, Google/Gmail, OpenAI/ChatGPT, PayPal, Netflix, Apple, fintech/banking**) and high-success Tier-1 pools (US/UK or SMSPool `pricing_option=1`) (`$0.20` -> **₦1,200**, `$0.50` -> **₦2,000**, `$1.00` -> **₦3,200**).
  * **Long-Term Rentals — Standard (`rental` / `standard`):** `flat_fee_kobo = 50000n` (**₦500**), `markup_bps = 3500` (**+35%**), `rounding_step_kobo = 10000n` (round up to **₦100**). Used for non-extendable (`type === 0`), short (1–3 day), or non-Tier-1 country rentals (`$2.00` -> **₦4,800**, `$5.00` -> **₦11,100**).
  * **Long-Term Rentals — Premium (`rental` / `premium`):** `flat_fee_kobo = 100000n` (**₦1,000**), `markup_bps = 4500` (**+45%**), `rounding_step_kobo = 10000n` (round up to **₦100**). Used for extendable (`type === 1`), 7–30+ day, US/UK/Tier-1, or high-demand single-service rentals (`$5.00` -> **₦12,400**, `$10.00` -> **₦23,700**).
  * **SMM — Standard (`smm` / `standard`):** `flat_fee_kobo = 10000n` (**₦100**), `markup_bps = 4000` (**+40%**), `rounding_step_kobo = 1000n` (round up to **₦10**). Used for basic/no-refill views, likes, and standard followers (`refill === false`) (`$0.05` -> **₦210**, `$0.28` -> **₦720**, `$1.00` -> **₦2,290** per order).
  * **SMM — Premium (`smm` / `premium`):** `flat_fee_kobo = 25000n` (**₦250**), `markup_bps = 5500` (**+55%**), `rounding_step_kobo = 5000n` (round up to **₦50**). Used for high-retention, non-drop, refill-enabled (`refill === true`), or Nigeria/US/UK-targeted curated services (`$1.00` -> **₦2,700**, `$2.50` -> **₦6,300** per order).

* **Order Snapshot & 83% Cost Guard:** Store `upstream_currency`, `upstream_cost_minor` (integer cents for OTP; micro-USD `1e6` for SMM), `fx_rate_micro_ngn`, `spread_bps`, `pricing_tier` (`standard` | `premium` | `override`), `pricing_rule_id`, `flat_fee_kobo`, `markup_bps`, `landed_cost_kobo`, and `charged_kobo` on every order row (and every rental extension row). Changing rules tomorrow must never mutate past orders or refunds. On purchase execution, extension, or every failover hop, verify:

  `landed_cost_kobo <= divFloor(charged_kobo * 83n, 100n)` (guarantees **>= 17% gross margin** pre-fee and **>= 15.5% net margin** after AllOTP absorbs the 1.5% Bachs bank-transfer/OPay fee). Abort pre-dispatch and auto-refund with `price_guard_exceeded` if exceeded.

### Additional Provider Quirks

* **SMSPool:**
  * **Webhook verification & retries:** Verify `X-SMSPool-Signature` (`t=<unix time>,v1=<hex HMAC-SHA256 of "<t>.<rawBody>">`, 5-min replay window), dedupe via `X-SMSPool-Event-Id` (unchanged across retries), and answer with **any 2xx within 5 seconds**. Non-2xx responses retry after **15, 45, and 90 seconds**; **HTTP 410 stops retries**.
  * **All 8 webhook events (Settings → Developer):**
    1. `order.code`: SMS arrived for one-time order. Prefer `order_code`, `code`, `full_code`, `unix_timestamp` over legacy `orderid`, `sms`, `full_sms`, `type`, `timestamp`.
    2. `order.status` (**opt-in** toggle: "Also send order.status events" in Settings): one-time order ended without a code (`status`: `expired`, `refunded`, or `cancelled`) — speeds up guaranteed auto-refunds.
    3. `rental.sms`: SMS arrived on a rental (`full_sms` only; extract OTP code locally).
    4. `rental.auto_extend`: rental auto-extension succeeded (`success: 1`) or failed (`success: 0`, e.g., `reason: "low_balance"` within 5 days of expiry).
    5. `rental.expiring`: fired once at `48`h and once at `24`h before expiry (`reminder`, `hours_left`, `expiration_date`, `auto_extend`, `balance_too_low`; skipped if rental duration < 2× lead time).
    6. `balance.low` (Business accounts only): balance dropped below alert threshold (USD strings); supplement to 10-min `/request/balance` polling.
    7. `subaccount.spend_limit` (Business accounts only; unused unless sub-accounts enabled).
    8. `webhook.test` (Settings "Send test event" button).
  * **Polling fallback (Updated):** **Prefer batch polling `POST /request/active`** (returns all active orders at once) instead of hammering per-order `POST /sms/check` (which triggers rate limits at high volume). Keep `POST /sms/check` (statuses `1` pending, `3` complete, `6` refunded) only for targeted single-order reconciliation. Handle cancel time-lock (`"cannot be cancelled yet"`) with delayed retry—never fail permanently.
* **SMM (JAP `SMM-A` & MoreThanPanel `SMM-B`):** Sync `type`, `min`, `max`, `refill`, and `cancel` flags; curate `Default`-only allowlists per provider (IDs do not match across panels) and disable drip-feed (`runs`/`interval`) in v1. Assert `currency === "USD"`, validate mixed Zod types (string `rate`/`min`/`max`/`start_count`/`remains`, single `refill: "1"` string vs. multi `refill: 1` number, inline `{ error }` in valid HTTP 200 batches), handle mixed HTTP status codes (`401`/`404`/`200` JSON `error`; validation order: service ID → quantity → balance), batch up to 100 IDs sequentially (~1s spacing, single-digit concurrency), map American `Canceled`, and treat `cancel: 1` on plural-only `orders=` as request-accepted (poll until settled). Normalize links before overlap checks: lowercase host, strip `www.`, strip `utm_*`/`igsh`/`si`/`fbclid` query params, strip trailing slash, alias `twitter.com` → `x.com`, plus strict `https://` and platform-specific URL checks.

### Concurrency, Reconciliation & Operational Invariants

* **OTP cancel-vs-SMS race lock:** Transition states atomically (`UPDATE orders SET status = 'canceling' WHERE id = $1 AND status = 'pending' RETURNING *`). If an SMS webhook arrived first (`status = 'received'`), block cancellation and refund.
* **Nightly ledger invariant:** Verify every wallet's `available_kobo` and `held_kobo` equals the signed sum of `ledger_entries`. Fire `CRITICAL` alert immediately on any mismatch.
* **Redis ephemerality:** All authoritative order, deposit, and refund state lives in Postgres; workers must recover cleanly if Redis restarts empty.
* Auth & PII: Require emailVerified before deposits/orders; configure trustedOrigins, auth endpoint rate limits, centralized requireOverwatchRole(), and encrypted backup recovery codes for Overwatch 2FA. Mask/purge raw OTP codes and phone numbers after retention TTL (30 days). Test pg_dumprestore into a scratch DB monthly.
* **Abuse & Legal:** Rate-limit `/api/orders` and `/api/deposits` per user and IP; state explicitly in `/terms` and `/acceptable-use` that third-party platforms may reject/ban accounts created with temporary numbers and wallets are non-withdrawable.

* **Owner Profit Withdrawal Invariant:** Never withdraw cash covering unspent customer wallet balances (`sum(available_kobo + held_kobo)`). Track **User Liability**, **Upstream Provider Float**, and **Realized Withdrawable Net Profit** (`captured_orders_kobo - landed_cost_kobo - refunds_kobo - gateway_fee_kobo - payout_and_infra_costs_kobo`) on Overwatch's Solvency card.

## 5. Authentication & Security (Better Auth)

* **Library:** **Better Auth** using Drizzle + Postgres adapter (shares DB with the ledger).
* **Local dev login:** Email + Password only (`Mailpit` at `localhost:8025` for verification/reset emails).
* **Google OAuth:** Wired behind env flag `Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)` so it turns on cleanly at launch with zero refactor.
* **Turnstile:** Better Auth `captcha` plugin with Cloudflare test keys in dev (`1x00000000000000000000AA` / `1x0000000000000000000000000000000AA`).
* **Overwatch Admin Gate:** Require `role ∈ {support, finance, owner}`, **`twoFactorEnabled === true`**, and 2FA-verified session on **every** `/overwatch/*` page and `/api/overwatch/*` route. Render TOTP QR codes locally in-browser.

## 6. UI & Design System

* **Icons:** **Phosphor Icons (`@phosphor-icons/react`)** (`regular` for nav, `duotone` for feature/empty states, `fill` for active badges).
* **Components:** **shadcn/ui** (Radix + Tailwind CSS) copied selectively into `apps/web/components/ui`.
* **Fonts:** `Inter` + `JetBrains Mono` (`tabular-nums` on all prices, IDs, OTP codes, and ledger columns).
* **Landing page (`/`):** Keep uncluttered and fast on slow mobile data—show **6–8 popular OTP apps** + **3–4 starter SMM highlights** with `"View all →"` links to public, server-rendered `/services` and `/smm`.
* **Order History (`/orders`):** Poll our DB; clearly display statuses: `Pending` (with countdown), `Still Dropping` (SMM progress bar), `Fulfilled`, `Partial` (auto-refunded amount shown), `Expired / Cancelled` (reason + refund shown).
* **Overwatch (`/overwatch`):** Dark slate theme, pinned KPI live strip, Solvency & Runway cards, and filterable **Refunds & Failed Orders** table with CSV export.

## 7. Build Order & Verification Rule


**Mandatory Phase Gate — Dual Acknowledgment (AI + Owner):** Work strictly one phase at a time. **NEVER advance to the next phase** until **BOTH** sides acknowledge the current phase works, in this exact order:
1. **AI Verification & Sign-Off:** Run all automated tests, builds, migrations, and smoke checks for the current phase; show concrete proof/evidence (commands executed, passing output, curl/test results, and any caveats); and explicitly state: **"Phase N verified — ready for owner sign-off."**
2. **Owner Explicit Confirmation:** Quan reviews/tests the phase and explicitly replies confirming it works (e.g., **"Phase N works, proceed"** / **"approved"**). Silence, partial checks, failing tests, or an unconfirmed "keep going" do **NOT** satisfy the gate. If anything fails or is incomplete, stay in the current phase and fix it first.
*(Phases 1–5 run 100% locally / in Codespaces with `docker compose up` + `bachs listen` — no Azure VM required until public HTTPS webhooks and staging.)*

1. **Phase 1:** Compose (`db`, `redis`, `mailpit`), Drizzle schema (incl. `pricing_rules` table seeded with all 6 `standard`/`premium` default rows across `otp`, `rental`, and `smm`, plus order pricing snapshot columns), append-only kobo ledger + passing **concurrent double-spend** and **duplicate-webhook** tests.
2. **Phase 2:** Better Auth (Email+Password, Turnstile dev keys, `admin` + `twoFactor` plugins), `/terms`, `/acceptable-use`.

3. **Phase 3:** Bachs sandbox checkout (`payment_method_types: ["NGN_BANK_TRANSFER", "NGN_OPAY"]`, `expires_in_minutes: 30`, zero card code paths, merchant-absorbs-fee mode, exact reported fee saved in `gateway_fee_kobo`), raw-body `X-Bachs-Signature-V2` verifier, `reconcile-deposits`.
4. **Phase 4:** OTP adapters (mock-herosms, mock-tigersms, mock-smspool → live small-budget tests), 3-tier waterfall routing (OTP-A → OTP-B → OTP-C), circuit breaker, webhooks (incl. opt-in SMSPool `order.status`, 15/45/90s retry handling) + batch polling fallback (`/request/active` for SMSPool), SMSPool `response=v2` + `Idempotency-Key` + `action: refunded|archived` cancel check, typed error handling, auto-refunds. (Follow-up Phase 4b: `RentProvider` with SMSPool as primary rental provider via `rental.sms` + `rental.expiring` webhooks, per-product `is_refundable`/`refund_within`/`refund_min_days` enforcement, 3s rental polling cache, local OTP extraction from `full_sms`, `Idempotency-Key` on `/purchase/rental`, optional HeroSMS `getRentNumber` backup, append-only `rental_messages` inbox, and prepaid extensions. Phase 4c: `EmailOtpProvider` for temporary emails once a dedicated temp-mail provider is selected — HeroSMS does not offer mails.)
5. **Phase 5:** SMM adapters (`mock-smm-v2` mirroring JAP & MoreThanPanel messy shapes → live minimum-quantity tests for `SMM-A` JAP & `SMM-B` MoreThanPanel), per-provider service ID mapping, micro-USD precision, mixed-type Zod schemas, HTTP 200 `error` checks, strict `https://` + platform/overlap checks, sequential 100-ID batch `orders=` polling (~1s spacing), `Canceled`/plural `cancel` handling, `needs_reconcile` timeout safety, partial refund math.

6. **Phase 6:** Overwatch core (`Live strip`, `Refunds & Failed Orders`, `Solvency` incl. Withdrawable Net Profit net of `gateway_fee_kobo` & payout fees vs. User Liability, `FX & Repricing` with `spread_bps`, `manual_override_micro_ngn`, `standard`/`premium` tier controls for `flat_fee_kobo`/`markup_bps`/`rounding_step_kobo`, per-service overrides, 83% cost guard indicator, and a live preview calculator for `$0.20`/$0.50`/$1.00`/$5.00`, `Provider Toggles`, `Audit Log`).
7. **Phase 7:** Storefront UI (Phosphor + shadcn/ui), Sentry Education, 2-tier WhatsApp/Telegram alerts, nightly `pg_dump` backup script.
```

