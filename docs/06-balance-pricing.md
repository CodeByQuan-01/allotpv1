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

