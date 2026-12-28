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
