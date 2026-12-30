# **2\. Locked-In Infrastructure & Tooling (Zero Extra Subscriptions)**

* **Build-phase hostname:** `https://allotp.codebyquan.me` (temporary subdomain for dev/testing; swap to dedicated domain from Name.com at public launch).  
* **Hosting (Dev/Staging):** One **Azure for Students**`Standard_B1ms` Linux VM (1 vCPU, 2 GB RAM \+ 2 GB swap, East US, auto-shutdown enabled overnight, deallocate when idle). **No Dokploy** — plain **Docker Compose**. *(Note: Phases 1–5 run 100% locally / in GitHub Codespaces using `docker compose up` \+ Bachs CLI webhook forwarding — Azure VM is NOT required until public HTTPS webhooks and staging.)*  
* **CI/CD:** **GitHub Actions** builds Docker images (`web`, `worker`, `migrate`) and pushes to **GHCR (`ghcr.io`)**. The Azure VM never compiles Next.js; it only runs `docker compose pull`, `docker compose run --rm migrate`, and `docker compose up -d --remove-orphans`. *(Do not use Watchtower—it is archived.)*  
* **Ingress:** **Cloudflare Named Tunnel** (`cloudflared` version **`2026.10.2` or newer**) mapping `allotp.codebyquan.me` → `http://web:3000`. Zero open inbound ports.  
* **Dev Environment:** **GitHub Codespaces** (primary, protects against laptop battery outages).  
* **Secrets:** **Doppler** (Team Student Plan) synced to Codespaces, GitHub Actions, and Azure. Never commit `.env` files.  
* **Passwords / Credentials:** **1Password** (2-yr Student).  
* **SSH:** **Termius** (Pro Student).  
* **Backups (No Microsoft 365):** Nightly `pg_dump` compressed and encrypted with **GPG** (locked in; do not use `age`), uploaded off-machine to **Cloudflare R2** (locked in: 10 GB-month free, 1M Class A, 10M Class B, \$0 egress so monthly restore drills cost \$0; paid Standard overage moves to \$0.0185/GB-month on Jan 1, 2027\) via `scripts/backup-db.sh` (awscli v2 S3 API preferred, `rclone` fallback; restore via `scripts/restore-db.sh` — docs/12 §5c). Never rely solely on local VM disk.  
* **Error & Cron Monitoring:** **Sentry Education Plan** (50K errors, 100K transactions, 1 GB attachments, 500 replays, 1 cron monitor on `reconcile-otp`). Scrub PII, API keys, webhook secrets, OTP codes, and phone numbers in `beforeSend`. At staging/launch, pair with **Honeybadger** (1 yr Student) for `/api/health` uptime \+ extra worker cron checks.  
* **Alerts:** Two-tier Notifier interface dispatching to **WhatsApp Cloud API** (free test number in dev) \+ **Telegram Bot** (guaranteed free backup \+ Daily 8:00 AM WAT digest):  
  * `WARNING`: Provider runway `< 5 days` (repeats every 12h, Redis-deduped).  
  * `CRITICAL`: Provider runway `< 1–2 days` (repeats every 1–2h; auto-marks offers unavailable at floor).  
  * `INFO`: Balance recovered (clears cooldown).

