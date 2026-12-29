# AllOTP Deployment Runbook — `allotp.codebyquan.me`

> **Goal:** get AllOTP live at `allotp.codebyquan.me` so you can test the real
> app (sign-up, deposits, webhooks) from a public HTTPS URL.
>
> **Why Vercel (not the Azure VM in the core docs):** your `codebyquan.me`
> nameservers already point at Vercel for your portfolio, so Vercel can host the
> DNS + SSL for a subdomain in ~2 minutes with zero Namecheap changes. The Azure
> VM remains the long-term target (it can run the background workers); Vercel is
> the fast path to a testable subdomain. See §8 for the worker caveat.

---

## 1. Every website you'll visit (and why)

| # | Service | URL | What you use it for | Needed for testing? |
|---|---------|-----|---------------------|---------------------|
| 1 | **GitHub** | https://github.com | Host the repo so Vercel can import + auto-deploy | ✅ Yes |
| 2 | **Vercel** | https://vercel.com | Host the app, create the Postgres DB, set env vars, attach the domain | ✅ Yes |
| 3 | **Cloudflare** | https://dash.cloudflare.com | Turnstile captcha widget (sign-up/sign-in bot protection) | ⚠️ **No for testing** — use the free test keys (§5). Only needed for real launch. |
| 4 | **Bachs** | https://docs.bachs.io (dashboard via bachs.io) | NGN payments (bank transfer / OPay) + the deposit webhook | ✅ Yes, to test deposits |
| 5 | ~~Namecheap~~ | https://namecheap.com | **Nothing.** Your nameservers already point at Vercel, so DNS is managed in Vercel. | ❌ No |

**Not needed yet (mocked):** HeroSMS, Tiger SMS, SMSPool, JAP, MoreThanPanel all
run in `mock` mode (`PROVIDER_MODE_*=mock`) — zero real accounts, zero real USD.
You'll add their dashboards in Phases 4/5/7 when you flip them to `live_test`.

---

## 2. The big picture — how it fits together

```
                         ┌─────────────────────────────────────────┐
  Browser ──HTTPS──►  Vercel  ──►  Next.js app (allotp.codebyquan.me)
                         │            ├─ /            storefront
                         │            ├─ /api/auth/*  Better Auth (sign-up/in, sessions)
                         │            ├─ /api/deposits/*   create Bachs checkout
                         │            └─ /api/overwatch/*  admin (2FA-gated)
                         │
                         └──►  Postgres (Vercel/Neon)  ◄── scripts/migrate.mjs
                                        ▲
   Bachs ──webhook──► /api/webhooks/bachs┘   (credits wallets on payment)
   (OTP/SMM providers ──webhook──► /api/webhooks/{herosms,tigersms,smspool}  — mock for now)
```

**Why each piece exists:**
- **Vercel** serves the app + terminates HTTPS + gives you the subdomain.
- **Postgres** is where the ledger, users, orders, and deposits live (the source of truth).
- **Bachs** takes the customer's NGN payment and tells us via webhook when it succeeded.
- **Webhooks** are how external services push events to us — they need a **public URL**, which is the whole reason you want the domain (they can't reach `localhost`).

---

## 3. Phase-by-phase walkthrough

### PHASE 0 — Already done (backend) ✅
Nothing for you here. The app type-checks clean, sign-up is verified working,
and `scripts/migrate.mjs` is ready. (I fixed a real bug where `emailVerified`
was a timestamp instead of a boolean — that would have broken every sign-up.)

---

### PHASE 1 — Put the code on GitHub  *(you)*
1. Create a new repo on https://github.com (e.g. `allotp`), then:
   ```bash
   cd /Users/codebyquan/allotp-v1
   git remote add origin git@github.com:<you>/allotp.git   # or use the HTTPS URL
   git add -A
   git commit -m "AllOTP: phases 1-6 backend + frontend"
   git branch -M main
   git push -u origin main
   ```
   **Why:** Vercel deploys from GitHub — every push auto-deploys, and Vercel
   needs the repo to import.

---

### PHASE 2 — Vercel project + database  *(you)*
2. https://vercel.com → **Add New… → Project** → import the `allotp` repo.
   - Framework preset: **Next.js** (auto-detected). Leave build settings default.
   - **Why same account:** the `codebyquan.me` DNS zone lives on the Vercel
     account your portfolio uses — the subdomain attaches cleanly only there.
3. In the project → **Storage → Create Database → Postgres** (Vercel's Neon-backed DB).
   - This auto-creates a `DATABASE_URL` env var in the project.
   - **Why:** serverless Vercel can't run your Docker Postgres; you need a managed one.
4. Copy the Postgres **connection string** from the Storage tab, then run migrations
   from your machine (this creates all 10 tables):
   ```bash
   cd /Users/codebyquan/allotp-v1
   DATABASE_URL="<paste-your-postgres-connection-string>" node scripts/migrate.mjs
   ```
   **Why:** the app expects tables (`user`, `wallets`, `ledger_entries`, …) that
   only exist after migrations run. Verified: this applies `0001`–`0010` cleanly.

---

### PHASE 3 — Environment variables + first deploy  *(you)*
5. Project → **Settings → Environment Variables**, add these (then **Redeploy**):

   | Key | Value | Why |
   |-----|-------|-----|
   | `DATABASE_URL` | *(already set in step 3)* | DB connection |
   | `BETTER_AUTH_SECRET` | run `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` and paste the output | signs auth cookies/tokens — must be secret + long |
   | `BETTER_AUTH_URL` | `https://allotp.codebyquan.me` | tells Better Auth its public URL (callbacks, email links, cookie domain) |
   | `TURNSTILE_SITE_KEY` | `1x00000000000000000000AA` | Cloudflare **test** key — always passes, no setup needed (§5) |
   | `TURNSTILE_SECRET_KEY` | `1x0000000000000000000000000000000AA` | matching test secret |
   | `PROVIDER_MODE_HEROSMS` … etc. | `mock` (all of them) | keeps OTP/SMM providers on local mocks — zero real spend |

6. **Deploy** (Vercel builds + publishes). Watch the build log — it must end green.
   **Why:** the build compiles the Next.js app; if your frontend has a type error
   it fails here (fix in your code, re-push).

---

### PHASE 4 — Attach the domain  *(you — the fast part)*
7. Project → **Settings → Domains** → add `allotp.codebyquan.me`.
8. Vercel auto-creates the DNS record (`allotp` CNAME → `cname.vercel-dns.com`)
   and issues an SSL certificate. Wait for the status to show **"Valid"** (~2 min).
   **Why this is fast:** your nameservers already point at Vercel, so Vercel owns
   the DNS zone and configures it itself. **You do nothing in Namecheap.**

---

### PHASE 5 — Point the outside world at it  *(you)*
9. **Bachs webhook** — in your Bachs dashboard, set the webhook/endpoint URL to:
   ```
   https://allotp.codebyquan.me/api/webhooks/bachs
   ```
   Subscribe to events: `collection.succeeded`, `collection.underpaid`,
   `collection.failed`, `checkout.expired`, `checkout.completed`.
   Copy the webhook **signing secret** into Vercel env as `BACHS_WEBHOOK_SECRET`.
   **Why:** this is how Bachs tells us "payment succeeded" so we credit the
   wallet. It only works once the app has a public URL.
10. **Bachs API key** — set `BACHS_SECRET_KEY` in Vercel env to your sandbox key
    (`sk_sandbox_…` from the Bachs dashboard). Sandbox = test money, no real charges.
11. **Turnstile** — for testing, the test keys from §3 are enough (no Cloudflare
    visit). For **real launch**, see §5.
12. **Test the full loop:**
    - Open `https://allotp.codebyquan.me`
    - Sign up → check the server/Vercel logs (or the `verification` table) for the
      verify link → verify → sign in
    - Make a deposit → pay in the Bachs sandbox → the webhook credits your wallet

---

## 4. Copy-paste reference

### Webhook URLs (give these to the providers)
| Provider | Webhook URL | Status |
|----------|-------------|--------|
| Bachs (payments) | `https://allotp.codebyquan.me/api/webhooks/bachs` | configure now |
| HeroSMS (OTP-A) | `https://allotp.codebyquan.me/api/webhooks/herosms` | mock — later |
| Tiger SMS (OTP-B) | `https://allotp.codebyquan.me/api/webhooks/tigersms` | mock — later |
| SMSPool (OTP-C) | `https://allotp.codebyquan.me/api/webhooks/smspool` | mock — later |

### Environment variables (Vercel → Settings → Environment Variables)
```
DATABASE_URL=<from Vercel Postgres / step 3>
BETTER_AUTH_SECRET=<generate: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))">
BETTER_AUTH_URL=https://allotp.codebyquan.me
TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
BACHS_SECRET_KEY=sk_sandbox_...
BACHS_WEBHOOK_SECRET=<from Bachs dashboard>
PROVIDER_MODE_HEROSMS=mock
PROVIDER_MODE_TIGERSMS=mock
PROVIDER_MODE_SMSPOOL=mock
PROVIDER_MODE_JAP=mock
PROVIDER_MODE_MORETHANPANEL=mock
PROVIDER_MODE_TEMPMAIL=mock
```

### Bachs endpoints (for reference)
- Sandbox API: `https://sandbox-api.bachs.io` (key prefix `sk_sandbox_`)
- Live API: `https://api.bachs.io` (key prefix `sk_live_`)
- API docs: https://docs.bachs.io

---

## 5. Turnstile — test keys now, real widget at launch

**For testing (no Cloudflare account needed):** use the built-in test keys —
they always pass and work on any domain:
- Site key: `1x00000000000000000000AA`
- Secret key: `1x0000000000000000000000000000000AA`

**For real launch** (why: test keys don't actually stop bots):
1. https://dash.cloudflare.com → **Turnstile** → **Add widget**
2. Domain: `allotp.codebyquan.me` (add `codebyquan.me` + `localhost:3000` too if you want)
3. Copy the **real** site key + secret key → replace the test keys in Vercel env → redeploy.

---

## 6. Testing checklist

- [ ] `https://allotp.codebyquan.me` loads the storefront
- [ ] Sign up returns 200 (not 500) — check Vercel runtime logs
- [ ] Verification email link works → email verified
- [ ] Sign in works → session cookie set
- [ ] Deposit creates a Bachs checkout (sandbox) → pay → webhook credits wallet
- [ ] `/api/overwatch/*` returns 401 without an admin session (gate works)
- [ ] Geo-block: a request with `x-vercel-ip-country: IR` returns 403

---

## 7. Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| Build fails on Vercel | Frontend type error | Fix in your code, re-push (Vercel rebuilds) |
| `/api/auth/*` returns 500 | `BETTER_AUTH_SECRET` missing, or migrations not run | Set the env var; run `scripts/migrate.mjs` against prod DB |
| Sign-up fails at DB write | `emailVerified` type | Already fixed (migration `0010`) — ensure it ran on prod |
| Domain shows "Invalid" | DNS not propagated | Wait a few min; nameservers must be Vercel's (they are) |
| Deposit webhook never fires | Wrong webhook URL / secret | Confirm `…/api/webhooks/bachs` + `BACHS_WEBHOOK_SECRET` set |
| Captcha fails | Test keys not set | Use the §5 test keys for now |

---

## 8. The one caveat: background workers

Vercel is **serverless** — it can't run long-running processes. These workers
won't run on Vercel:
- `poll-orders` (OTP/SMM delivery polling)
- `poll-balances` (10-min provider balance refresh)
- `reconcile-deposits` / `reconcile-smorders`

**For testing the domain + auth + deposits:** this is fine — webhooks (push) do
the heavy lifting; polling is only a fallback.

**For full production:** run the workers on a small separate host (the Azure VM
from the core docs, or a tiny container host), pointed at the same Postgres. That's
a later step — it doesn't block getting `allotp.codebyquan.me` live and testable now.

---

## Quick start (TL;DR)
1. Push to GitHub
2. Vercel → import repo → create Postgres → run `node scripts/migrate.mjs` with that URL
3. Vercel env: `BETTER_AUTH_SECRET` (generate), `BETTER_AUTH_URL=https://allotp.codebyquan.me`, Turnstile test keys, `PROVIDER_MODE_*=mock` → Deploy
4. Vercel → Domains → add `allotp.codebyquan.me` → wait for "Valid"
5. Bachs dashboard → webhook → `https://allotp.codebyquan.me/api/webhooks/bachs` + set `BACHS_SECRET_KEY`/`BACHS_WEBHOOK_SECRET`
6. Test sign-up → deposit → wallet credit

---

## 9. Catalog curation — real provider service IDs

> **Owner: Quan — required before the first REAL order.**
> The rows `pnpm db:seed` inserts (`scripts/seed-catalogs.mjs`) are
> **placeholders that only the local mocks accept**. Real HeroSMS / Tiger SMS /
> SMSPool / JAP / MoreThanPanel orders need **their** service IDs. Curation is
> DATA (SQL rows), not migrations — and the seed script must **never** run
> against a production DB (it would insert placeholder rows).

### 9.1 OTP catalog — `otp_services`

| Column | Meaning |
|--------|---------|
| `service_key` | Internal key, unique (e.g. `whatsapp`) — what the API/frontend references |
| `display_name` | What customers see ("WhatsApp"). **The only label customers ever see** — provider names are never exposed |
| `country_code` | `234` = Nigeria, `0` = any |
| `tier` | `standard` \| `premium` (selects the pricing rule) |
| `herosms_service_id` / `tigersms_service_id` / `smspool_service` | The **exact** service identifier each provider's buy endpoint expects. Leave NULL for a provider that doesn't carry the service — the waterfall skips empty IDs |
| `upstream_cost_cents` | Integer **USD cents** you pay per number (e.g. `20` = $0.20). Never a float |

### 9.2 SMM catalog — `smm_services`

| Column | Meaning |
|--------|---------|
| `category` / `metric` | e.g. `instagram_followers` |
| `service_name` | Customer-facing name (also the dedupe key in the seed script) |
| `type` | Keep `"Default"` for v1 |
| `jap_service_id` / `morethanpanel_service_id` | The panel's integer service ID |
| `min` / `max` | Orderable quantity range (units) |
| `refill` / `cancel` | Whether that panel service supports refill/cancel |
| `rate_micro_usd` | Integer micro-USD **per 1,000 units** (`900000` = $0.90/1k) |

### 9.3 Getting the real IDs

- **SMM panels (JAP / MoreThanPanel)** — standard panel API; list everything with your key:
  ```bash
  curl -s -X POST "https://<panel-host>/api/v2" \
    -d "key=<YOUR_KEY>" --data-urlencode "action=services" \
    | jq '.[] | {service, rate, min, max, refill, cancel}' | head -60
  ```
  Map: `service` → `*_service_id`, `rate` → `rate_micro_usd` (check whether the
  panel quotes per-1k or per-unit — the schema is **per 1,000 units**),
  `min`/`max`/`refill`/`cancel` straight across.
- **OTP providers (HeroSMS / Tiger SMS / SMSPool)** — each dashboard exposes a
  service/price list; copy the identifier their **buy/order** endpoint expects.
  The adapters pass `herosms_service_id` / `tigersms_service_id` /
  `smspool_service` through verbatim, so it must match the provider's docs
  exactly. Start with the apps you'll actually sell (WhatsApp, Telegram,
  Google, TikTok, ChatGPT, …) in NG (234) + any (0).

### 9.4 Upsert a curated row (idempotent — safe to re-run)

```sql
INSERT INTO otp_services
  (service_key, display_name, country_code, tier,
   herosms_service_id, tigersms_service_id, smspool_service, upstream_cost_cents)
VALUES
  ('whatsapp', 'WhatsApp', 234, 'premium', '<REAL_ID_A>', '<REAL_ID_B>', '<REAL_ID_C>', 30)
ON CONFLICT (service_key) DO UPDATE SET
  display_name        = EXCLUDED.display_name,
  herosms_service_id  = EXCLUDED.herosms_service_id,
  tigersms_service_id = EXCLUDED.tigersms_service_id,
  smspool_service     = EXCLUDED.smspool_service,
  upstream_cost_cents = EXCLUDED.upstream_cost_cents,
  updated_at          = now();
```

SMM rows follow the same pattern (dedupe on `service_name` — see
`scripts/seed-catalogs.mjs` for the exact column list). Run against the prod
`DATABASE_URL`. A curation UI in Overwatch is a later phase; until then this
SQL **is** the workflow.

### 9.5 Pricing sanity check before selling

Customer price comes from `pricing_rules` via `resolvePricing()`
(`packages/db/src/pricing.ts`): landed kobo is computed from
`upstream_cost_cents` × FX × `(1 + markup_bps/10000)` + `flat_fee_kobo`,
rounded to `rounding_step_kobo`. The resolver's tests reproduce the docs'
**$0.20 → ₦900** worked example — after curating costs, re-check that example's
inputs still produce sane NGN prices (margins must cover Bachs fees + FX
volatility). Integer math only — no floats anywhere in this chain.

### 9.6 First real order (do this once, small)

1. `pnpm verify:providers` → all green (read-only balance checks).
2. Fund **one** provider minimally (~$5–10) and flip only that one:
   `PROVIDER_MODE_<X>=live_test`. The waterfall fails over A→B→C, so one funded
   provider is enough.
3. Place the smallest possible order via the API; watch the `orders` +
   `ledger_entries` rows and the provider's dashboard.
4. Confirm the customer saw the **anonymized label** and the correct NGN price.

---

## 10. Long-term: the Azure VM (workers need a persistent process)

Vercel is serverless — the background workers (`poll-orders`, `poll-balances`,
`reconcile-deposits`, `reconcile-smorders`) **cannot run there** (§8). The core
docs' target is an **Azure VM running the whole stack in Docker, exposed via a
Cloudflare Tunnel** (no open inbound ports). That's a prep runbook, not today's
work: **see `docs/12-azure-tunnel-deployment.md`** — including the honest DNS
constraint for moving `allotp.codebyquan.me` off Vercel.

**Interim option (no DNS changes):** keep the web app on Vercel and run only
`apps/worker` on any small host (or this Mac) pointed at the same production
`DATABASE_URL` + provider env. Webhook-driven flows (deposits, OTP delivery)
work without it; polling is the fallback that needs a home.
