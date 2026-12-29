# AllOTP on Azure — VM + Docker + Cloudflare Tunnel (the long-term target)

> **Status: PREP RUNBOOK — not active.** Azure is suspended for now; execute
> this when its restrictions are lifted. Until then the app is tested locally
> (Docker on this Mac) and/or on Vercel (`docs/11-deployment.md`).
>
> **Why this doc exists:** the core docs (§2/§3) target an Azure VM running the
> full stack in Docker, exposed through a Cloudflare Tunnel. Vercel was the fast
> path to a testable subdomain — but it is **serverless**, and AllOTP has parts
> that need a persistent process. This doc explains exactly that gap, the DNS
> constraint nobody mentions until cutover day, and the step-by-step to move.

---

## 1. Why Vercel isn't the end state

Vercel runs request-scoped functions. These AllOTP pieces need something that
**stays alive**:

| Piece | What it does | On Vercel? |
|-------|--------------|------------|
| `apps/worker` → `poll-orders` | Polls OTP/SMM providers for delivery status (fallback when webhooks miss) | ❌ |
| `apps/worker` → `poll-balances` | Refreshes provider balances every 10 min (feeds the waterfall's spend decisions) | ❌ |
| `apps/worker` → `reconcile-deposits` / `reconcile-smorders` | Catches stuck/mismatched records | ❌ |
| Postgres + Redis | Managed equivalents exist (Neon, Upstash) — fine, but add per-use cost | ⚠️ managed only |
| Next.js web + API | Request-scoped — Vercel's sweet spot | ✅ |

**What actually breaks without workers:** nothing on the happy path — webhooks
(push) drive deposits and OTP delivery. What degrades: orders whose webhook
never arrives stay `pending` until someone reconciles them manually, and
provider balances go stale (the waterfall may pick a provider that's actually
broke → avoidable failover noise). Tolerable for testing; not for launch.

---

## 2. Target architecture

```
                        Internet
                           │  (HTTPS, Cloudflare edge: TLS + DDoS + WAF)
                           ▼
                  Cloudflare Tunnel (cloudflared)
                           │  OUTBOUND-only connection from the VM
                           │  → no open inbound ports, no static IP, no cert wrangling
                           ▼
┌──────────────────── Azure VM (Docker Compose) ────────────────────┐
│  web      Next.js (standalone build)          :3000 (internal)    │
│  worker   apps/worker loops (poll/reconcile)  (no port)           │
│  redis    queue / rate-limit / cache          :6379 (internal)    │
│  db       Postgres 16                         :5432 (internal)*   │
└────────────────────────────────────────────────────────────────────┘
   * Keep Postgres MANAGED at first (Neon/Vercel Postgres) — self-hosting the
     DB on the same VM as the app means you own its backups. Move it to the VM
     only after the backup/restore drill in §6 passes.
```

**Why a tunnel instead of opening ports:** the VM never listens on the public
internet. `cloudflared` dials *out* to Cloudflare and accepts traffic back
through that connection — no inbound firewall rules, no IP to whitelist, TLS
terminated at the edge. It also means the VM can live behind any NAT.

---

## 3. The DNS constraint (read before promising a cutover date)

`allotp.codebyquan.me` currently resolves through **Vercel's DNS** (your
`codebyquan.me` nameservers point at Vercel). A Cloudflare Tunnel custom
hostname gets a valid TLS certificate **only if the hostname lives in a
Cloudflare-managed DNS zone** (`cloudflared tunnel route dns` creates the CNAME
to `<tunnel-id>.cfargotunnel.com` inside that zone). Pointing a
non-Cloudflare zone (Vercel DNS) at `cfargotunnel.com` will not get you a
trusted cert.

Your options, honestly ranked:

| Option | What it means | Verdict |
|--------|---------------|---------|
| **A. Hybrid (recommended first step)** | Web stays on Vercel (HTTPS + DNS already solved). Only `worker` runs on the Azure VM, pointed at the same managed Postgres. **Zero DNS changes.** | ✅ Do this when workers are needed |
| **B. Full VM, quick-tunnel URL** | Entire stack on the VM, exposed at an ephemeral `https://<random>.trycloudflare.com` URL. No custom domain, no cert issues. | ⚠️ Good for demos/staging; webhooks need a stable URL, so not for production |
| **C. Full VM + custom domain** | Move the `codebyquan.me` DNS zone (or just delegate `allotp` via a Cloudflare for SaaS / separate zone) to Cloudflare, then `route dns`. | ⚠️ Affects your portfolio domain — deliberate decision, bigger blast radius |

**Recommendation:** A now (worker-only on the VM), C later only if/when you
want to own the whole serving path. B only for throwaway demos.

---

## 4. Runbook — Option A (worker-only on the VM)

The smallest useful deployment. Web stays on Vercel; the VM runs one container.

### 4.1 VM + Docker  *(you)*
1. Azure Portal → **Virtual machine** → Ubuntu 22.04/24.04 LTS, smallest
   **B-series** (workers are idle-mostly; 1–2 vCPU / 1–2 GiB is plenty), SSH key
   auth, no public inbound ports needed (the VM only makes outbound connections —
   but you need SSH: allow port 22 from your IP, or use Azure's serial console).
2. SSH in, install Docker:
   ```bash
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker $USER   # re-login after
   ```

### 4.2 Secrets via Doppler  *(plan of record — docs §2/§3)*
Doppler is the single source of truth for every environment; `.env` files are
the local-dev stopgap only.
1. Install the CLI on the VM:
   ```bash
   curl -Ls https://download.doppler.com/cli/latest | sh
   doppler login            # browser/device flow
   doppler setup            # point at the allotp project + the dev/prd config
   ```
2. The worker only needs: `DATABASE_URL`, provider keys +
   `PROVIDER_MODE_*`, `REDIS_URL` (if the worker uses it), `BETTER_AUTH_SECRET`
   (if it verifies sessions), `BACHS_*` for deposit reconciliation.
3. Run it under Doppler so secrets never touch disk:
   ```bash
   doppler run -- docker compose -f docker-compose.worker.yml up -d
   ```
   (Doppler also integrates with GitHub Actions and Azure Key Vault if you want
   CI/CD-pushed secrets instead of the CLI.)

### 4.3 Worker container
**Prereq (AI task when Azure is ready):** the repo has a dev
`docker-compose.yml` (db/redis/mailpit/mocks) but **no production worker
compose file or worker Dockerfile yet** — that must be built first (small:
multi-stage Dockerfile for `apps/worker`, `docker-compose.worker.yml` with
restart policy + healthcheck + Doppler-injected env).

Then on the VM:
```bash
git clone https://github.com/CodeByQuan-01/allotpv1.git && cd allotpv1
doppler run -- docker compose -f docker-compose.worker.yml up -d
docker compose -f docker-compose.worker.yml logs -f worker
```

### 4.4 Verify
- Worker logs show poll cycles hitting the DB (no auth errors).
- `SELECT` a fresh `poll`/heartbeat row (or watch `provider_balances.updated_at`
  tick every ~10 min on Vercel's DB — proof the VM worker is writing).
- Kill test: stop the worker → `poll-balances` stops updating → restart →
  resumes.

---

## 5. Runbook — Option C (full stack on the VM + tunnel)

Only after Option A proves stable, and only with the DNS decision (§3) made.

1. **Prod compose + Dockerfile** (prereq, same as §4.3 but for `web`):
   Next.js `standalone` output, `docker-compose.prod.yml` with `web`, `worker`,
   `redis` (+ managed `DATABASE_URL` from Doppler at first).
2. **Cloudflare:**
   ```bash
   # on the VM
   cloudflared --version          # install: see pkgx/deb from GitHub releases
   cloudflared tunnel login       # browser auth to your Cloudflare account
   cloudflared tunnel create allotp
   # ~/.cloudflared/config.yml:
   #   tunnel: <TUNNEL_ID>
   #   credentials-file: /root/.cloudflared/<TUNNEL_ID>.json
   #   ingress:
   #     - hostname: allotp.codebyquan.me
   #       service: http://web:3000
   #     - service: http_status:404
   cloudflared tunnel route dns allotp allotp.codebyquan.me   # only if the zone is on Cloudflare DNS
   ```
3. **Run cloudflared as a systemd service** (survives reboot, auto-restarts).
4. **Migrations + env:** `DATABASE_URL=... node scripts/migrate.mjs` against the
   prod DB; all app secrets via Doppler (§4.2). Webhook URLs stay the same
   (`https://allotp.codebyquan.me/api/webhooks/...`) — Bachs/providers don't
   care what's behind the domain.
5. **Cutover:** flip DNS (per §3 — zone move or delegation), watch cert issue at
   the Cloudflare edge, re-test the full loop from `docs/11` §6 (sign-up →
   deposit → webhook credit), then decommission the Vercel project.
6. **Self-hosting Postgres (optional, later):** only after a backup/restore
   drill (§6) — `db` container on the VM with a named volume, `pg_dump` cron.

---

## 5b. Dokploy — the chosen VPS path (repo is ready for it)

> **Status: repo-side prep DONE (this commit).** Dokploy itself is installed on
> the VPS when it's provisioned. Dokploy = self-hosted PaaS on the VM: dashboard,
> built-in Traefik reverse proxy, automatic Let's Encrypt, env vault, GitHub
> auto-deploy. It replaces the manual Caddy/tunnel steps of §4–§5.

### What's already in the repo for Dokploy
| Artifact | Purpose |
|---|---|
| `Dockerfile` | Web app — 3-stage, Next.js `output: "standalone"` (~150MB image), non-root, secrets never baked in (`.dockerignore` excludes `.env*`) |
| `apps/worker/Dockerfile.worker` | Worker — esbuild-bundles to ONE 1.2MB CJS file; runtime image has **zero node_modules** (~60MB) |
| `docker-compose.prod.yml` | Alternative single-command deploy (web + worker + optional db/redis profiles) |
| `.env.example` | Full env surface with placeholders — mirror these into Dokploy's env |

### Setup on the VPS (when provisioned)
1. **Install Dokploy**: `curl -sSL https://dokploy.com/install.sh | sh` (confirm
   the current command at dokploy.com/docs). Dashboard defaults to **port 3000**
   — same as our app; either move Dokploy's port in its settings or accept that
   the app container's 3000 is internal-only (Traefik fronts it — recommended).
2. **Create project → environment (production)**.
3. **Service `web`**: Application → GitHub repo → Build type **Dockerfile**
   (path `Dockerfile`) → internal port 3000 → **Domain**: `allotp.codebyquan.me`
   (Dokploy issues the Let's Encrypt cert via Traefik automatically). DNS: an
   **A record → VPS IP** — your zone can stay on Vercel DNS (it's just DNS).
4. **Service `worker`**: Application → same repo → Dockerfile path
   `apps/worker/Dockerfile.worker` → **no port, no domain** (background loops
   only). This is what Vercel could never run (docs/11 §8).
5. **Database**: Dokploy's managed Postgres (or Neon) → put `DATABASE_URL` in
   the env of both services.
6. **Env vars**: paste the `.env.example` keys into Dokploy's env UI — or connect
   **Doppler as Dokploy's secrets provider** so Doppler stays the source of truth
   (docs/12 §4.2). Production values: `BETTER_AUTH_URL=https://allotp.codebyquan.me`,
   real Turnstile keys, `BACHS_SECRET_KEY`, provider keys + `PROVIDER_MODE_*=live_test`
   when funded.
7. **Migrations** (one-off): Dokploy → one-off container / SSH into the VM:
   `DATABASE_URL=... node scripts/migrate.mjs` (uses the same image; runs 0001–0011).
8. **Auto-deploy**: connect the GitHub repo → Dokploy redeploys `web` + `worker`
   on push to main. Webhook URLs don't change (same domain):
   `https://allotp.codebyquan.me/api/webhooks/{bachs,herosms,tigersms,smspool}`.

### Caveats
- **Geo-block goes quiet**: `proxy.ts` reads `x-vercel-ip-country` / `cf-ipcountry`;
  Traefik provides neither, so the IR/KP/MM block is a no-op behind plain Dokploy.
  Options: proxy the domain through Cloudflare (orange-cloud → `cf-ipcountry`
  works, + free WAF/DDoS), or add a MaxMind geo module later. Decide at launch.
- **Dokploy's own dashboard** should be firewalled to your IP (or VPN) — it
  controls every deployment.
- **Backups**: enable Dokploy's Postgres backup template OR the §6 cron — don't
  skip; the ledger is the business.

---

## 6. Backups & alerts (Phase 7 — do not skip)

- **DB:** nightly `pg_dump` (cron on the VM) → offsite (r2/S3 or even a second
  cheap VM). **Restore-drill it once** before trusting it.
- **Alerts:** Sentry on `web` + `worker` (Doppler-injected DSN); a simple
  healthcheck ping (e.g. healthchecks.io cron ping from each worker loop) so a
  silently-dead worker pages you instead of stalling orders.
- **Ledger integrity:** the append-only ledger + `reconcile-deposits` already
  guard money; the alerting above is what makes you *notice* when a guard trips.

---

## 7. Current-state checklist (what exists today)

- [x] Local Docker stack (db/redis/mailpit/5 mocks) — this Mac, port 5433
- [x] Migrations 0001–0011 + `scripts/migrate.mjs` (any Postgres)
- [x] Workers implemented (`apps/worker`) — they just need a host
- [x] Doppler chosen as secrets manager (CLI + syncs not yet wired — see §4.2)
- [ ] Production `Dockerfile` + `docker-compose.worker.yml` / `docker-compose.prod.yml`
- [ ] Azure VM provisioned (suspended)
- [ ] Doppler project created + secrets loaded (needs your account)
- [ ] Production DB (Neon/Vercel Postgres now; VM Postgres later)
- [ ] DNS decision for Option C (§3)