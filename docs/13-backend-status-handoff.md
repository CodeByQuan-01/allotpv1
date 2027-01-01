# Backend Status & Handoff Log

> Written Jan 1, 2027 after the backend build-out wave. Companion to
> `docs/BACKEND-ISSUES.md` (Quan's tracker — this doc does NOT replace it;
> recheck/close items there per its own workflow). Commit range:
> `269a8d8..HEAD` on `main` (all pushed). Verification at write time:
> **169 tests green** (db 11 · providers 133 · root 25) · `tsc --noEmit` clean ·
> worker builds · both Docker images build (web 336MB / worker 243MB).

---

## 1. Runtime snapshot (dev machine)

| Thing | State |
|---|---|
| Dev database | Docker `allotp-v1-db-1` on **:5433**, db `allotp`. Migrations **0001–0015 applied**. |
| Test database | `allotp_test` (same server) — **all suites run here**; guards refuse any DB whose name lacks "test" (a `pnpm test` against the dev DB once wiped it; that's why this exists). |
| Worker | `node --env-file=.env.local apps/worker/dist/main.js` — 6 loops (poll-orders 5s, poll-smorders 30s, poll-rentals 10s, poll-balances 10m, reconcile-deposits 5m, retention-purge daily). Restart after every worker rebuild: `kill <pid>` then the command above. Logs: `/tmp/allotp-worker.log`. |
| Dev server | **Quan runs it himself** (`pnpm dev`). If routes 500 globally, a compile error somewhere poisons the whole graph — check the browser's error payload. Stale-chunk hydration mismatches after long runs: `rm -rf .next` + restart. |
| Mocks | herosms :9101, tigersms :9102, smspool :9103, smm-jap/smm-morethanpanel via `mocks/smm-v2` (has `/__mock/set_status {orderId,status,remains}` to simulate delivery progress). Mailpit :8025 (UI) / :1025 (SMTP). |
| Health | `GET /api/health` (public: app+DB liveness) · `GET /api/overwatch/health` (staff: per-loop heartbeat freshness from `worker_heartbeats`). |
| Your dev account | Re-created after the wipe (`quan@allotp.local`, email-verified, password as set during planting). Role `user`. |

Commands: tests `pnpm test` (no env needed — vitest pins `allotp_test`) ·
migrate `pnpm db:migrate:local` (dev) / `DATABASE_URL=...allotp_test node scripts/migrate.mjs` (test) ·
worker rebuild `cd apps/worker && pnpm run build` · typecheck `pnpm exec tsc --noEmit`.

---

## 2. What the backend now has (complete scope)

- **Auth**: Better Auth (email+password, Google-ready, staff 2FA w/ encrypted backup codes, Turnstile, rate limits, geo-block proxy for IR/KP/MM).
- **Wallet/deposits**: integer-kobo money, append-only ledger, Bachs hosted checkout (customer-pays fee), `GET /api/deposits/:id` (UUID **or** checkout id), webhook claim guards (no double-credit), underpaid/amount-mismatch → Sentry alerts for manual reconciliation, reconcile-deposits worker (guarded batch expiry).
- **OTP orders**: curated catalog, waterfall dispatch (HeroSMS/TigerSMS/SMSPool), **capture-on-delivery** (hold released + `capture` ledger row at `received`), pollers + webhooks, 30-min stuck-pending sweeper, `expiresAt` countdown field.
- **SMM orders**: JAP/MoreThanPanel waterfall, partial-refund math, **progress persistence** (`start_count`/`remains` on every poll — change-only writes), stuck-no-provider sweeper, duplicate-order advisory lock (409), progress fields + `serviceName` on GET.
- **Rentals (Phase 4b)**: full API + webhook + worker (purchase/retry, messages inbox, extend, cancel w/ refundEligibility, expiry, reminders, extension reconcile), 30-day PII retention purge, contract in **`docs/11-rentals-api.md`**.
- **Pricing**: single `resolvePricing` path everywhere, 83% cost guard, FX pipeline, **Overwatch pricing PATCH** (tier knobs + per-service overrides), **SMM price-preview endpoint** (`GET /api/smm/services/[id]/price?qty=N` — kobo only) closing the cost/margin leak.
- **Observability**: Sentry (web+worker, DSN-gated, no Crons — quota exhausted; errors/logs/traces only), worker heartbeats → Overwatch health route + `HEARTBEAT_PINGS` dead-man helper (Uptime Kuma/healthchecks-ready, unset = no-op).
- **Ops**: R2 backup/restore scripts (GPG, drill-verified), Cloudflare Named Tunnel config + runbook (`scripts/cloudflare-setup.md`, docs/12 §5c/§6), Docker images build, `pnpm dev:all`.
- **Audit history**: full backend perf/correctness audit + adversarial mistake-hunt; all P0/P1 fixed (see commit messages `fc4578a`, `0c369f3`, `98139fc`, `a8488ce`).

---

## 3. BACKEND-ISSUES cross-reference (#2–#11)

| # | Item | Status | What's left, and by whom |
|---|---|---|---|
| 2 | `BACHS_SECRET_KEY` empty | **OPEN — config (Quan)** | Paste sandbox keys → restart dev server → live deposit E2E. Since then: deposits route gained rate limit + 10s Bachs timeout; webhook claim guards landed. |
| 3 | `GET /api/deposits/:id` | **LANDED** (commit `8e7c3b3`) | Quan's authenticated E2E re-test (his doc notes it pending). |
| 4 | Catalog endpoints | **RESOLVED** (Quan verified live) | ⚠️ `/api/smm/services` payload CHANGED by #9 fix (no `rateMicroUsd`/`pricing`) — re-verify if anything consumed the old shape. |
| 5 | Pricing PATCH | **LANDED** (`0afd394`, 403/400/404 paths verified) | Quan's authenticated re-test (his doc notes pending). |
| 6 | Orders `expiresAt` | **RESOLVED** (Quan E2E-verified Jan 1) | — |
| 7 | SMM progress fields | **FIXED this wave** | Fields existed but values were broken (#10/#11) — both fixed; Quan re-tests (#7 closes with them). |
| 8 | Rentals | **API LANDED** (`c1e7d48`) + docs/11 | Quan builds `/rentals` UI against docs/11. |
| 9 | SMM cost/margin leak | **BACKEND FIXED this wave** | New: `GET /api/smm/services/[id]/price?qty=N` (kobo only); public catalog strips `rateMicroUsd` + `pricing`. **Quan's side**: switch the order form to the preview endpoint; decide the SSR interim (strip `rateMicroUsd`/`pricing` from `getSmmCatalog()` — his file — until the switch lands). The RSC flight payload on `/smm/order` still carries them until he does. |
| 10 | `serviceName` always null | **FIXED this wave** | `smmServiceId` now threaded route → dispatch → INSERT. Quan re-tests: place SMM order → GET shows curated name. |
| 11 | Progress never populates | **FIXED this wave** | Poller persists `start_count`/`remains` (change-only). Quan re-tests against the mock (`/__mock/set_status` can drive `remains` down). |

---

## 4. What is left ON QUAN (the complete list)

**A. Today (dev loop):**
1. `rm -rf .next` → restart dev server (fixes the stale-chunk hydration error on /sign-in).
2. Sign in (`quan@allotp.local`) — account exists, verified.
3. Re-test #3, #5 (authenticated paths), then #7/#10/#11 after placing an SMM order.
4. #9 frontend: point the order form at `/api/smm/services/[id]/price?qty=N`; interim-strip `rateMicroUsd`/`pricing` from `getSmmCatalog()` (his file) until the switch ships.

**B. Frontend builds:** `/rentals` UI per `docs/11-rentals-api.md` (contract is final); Overwatch health view can consume `GET /api/overwatch/health`.

**C. Config/keys (`.env.local`, then restart dev server):**
- `BACHS_SECRET_KEY` + `BACHS_WEBHOOK_SECRET` (sandbox `sk_sandbox_...`) → then register the webhook URL (tunnel or prod domain) in the Bachs dashboard.
- Provider keys: `SMSPOOL_API_KEY`, `HEROSMS_API_KEY`, `TIGERSMS_API_KEY` (+ fund ONE provider ~$5–10) → `pnpm verify:providers` → switch `PROVIDER_MODE_*` to `live_test`.
- `SENTRY_AUTH_TOKEN` (project:releases) → production source-map upload.
- `GOOGLE_CLIENT_ID`/`SECRET` (+ redirect URIs) → the "Continue with Google" button activates automatically.
- Turnstile **prod** keys at launch.

**D. Infra (VPS-time, one sitting):**
1. Provision VPS + Dokploy; deploy both images; Doppler login + project wiring.
2. Cloudflare account per `scripts/cloudflare-setup.md` (zone decision → tunnel create → `route dns` → orange cloud for `cf-ipcountry` geo-block + WAF).
3. Register prod webhook URLs in all provider cabinets (`/api/webhooks/{bachs,smspool,herosms,tigersms}`).
4. Uptime Kuma on Dokploy → push monitors per worker loop → set `HEARTBEAT_PINGS="poll-orders=<url>,..."` (helper already shipped; unset = silent).
5. R2 bucket + API token + GPG key → backup cron (docs/12 §5c) → one restore drill.
6. Phase 7: alerting rules, on-call email routing.

**E. Decisions awaiting owner (defaults already implemented):**
- Underpaid deposits: currently **alert + manual reconcile** (no auto-credit — avoids double-credit on a later `succeeded`). Confirm or change.
- Overpayment: base amount credited, excess absorbed (documented in Bachs handler). Confirm.
- PII retention: **30-day purge implemented** (orders phone/OTP terminal-only; rental_messages deleted; rentals phone NULLed). Confirm or adjust window.
- Auto-extend: never charges, flags `needs_reconcile` + alert. Confirm.

---

## 5. Deferred / known limitations (backend, deliberate)

- **Bachs auto-reconciliation** (query missed webhooks): no documented session-retrieve endpoint + no keys — Phase 7 once both exist. Late `succeeded` webhooks after expiry are handled (claim guards credit them).
- **Uptime Kuma live-ping test**: deferred until real push URLs exist (VPS).
- **Rate-limiter fairness**: check-then-consume landed; per-IP buckets on CGNAT are still shared (inherent to IP keying) — Redis/Upstash when multi-instance.
- **P2-16/P2-17** (webhook `?token=` log redaction, KPI caching): documented, skipped as low-value.
- **Sentry Crons**: removed everywhere (quota exhausted); heartbeats + errors are the replacement.
- **Catalog N+1** (`resolvePricing` per item): acceptable at 4–7 rows; revisit if the catalog grows.

---

## 6. Incident log (for the record)

- **Dev-DB wipe (Dec 30)**: `pnpm test` run with `DATABASE_URL` pointed at the shared dev DB — `truncateTables()` in the db-package suites truncated `user`/`session`/`orders`/`deposits`/`ledger`/`wallets`. Fixed permanently: dedicated `allotp_test` DB + name guards in all three DB-touching suites + vitest env pinning. All owner data at the time was test data; the owner's account was re-created Jan 1.
- **Stale-chunk hydration (/sign-in, Jan 1)**: server output was provably correct (`googleEnabled:false` — env empty); the browser ran an old client bundle across dev-server restarts. Fix: `rm -rf .next` + restart + fresh tab.
