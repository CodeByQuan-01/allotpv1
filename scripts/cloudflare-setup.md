# Cloudflare setup — AllOTP Named Tunnel + R2 backups

Companion runbook for the committed artifacts:

| Artifact | What it is |
|---|---|
| `cloudflared/config.yml.example` | Production tunnel config template (fill in UUID, then deploy) |
| `scripts/backup-db.sh` | Nightly `pg_dump` → gzip → GPG → Cloudflare R2 (+ retention prune) |
| `scripts/restore-db.sh` | Guarded restore from R2 (drill procedure: docs/12 §5c) |
| docs/12 §5c | cloudflared compose snippet, orange-cloud/WAF, backup cron, dev quick tunnel |

Nothing here requires app-code changes — these are deployment/backup artifacts
you flip on when ready. **The DNS-zone decision in docs/12 §3 comes first**:
`cloudflared tunnel route dns` only issues a trusted cert if the hostname lives
in a Cloudflare-managed zone.

---

## 1. One-time account setup (Cloudflare dashboard)

1. Sign in at <https://dash.cloudflare.com> (account that should own
   `codebyquan.me` traffic — see the DNS decision below).
2. **DNS zone decision** (docs/12 §3): either move the `codebyquan.me` zone to
   Cloudflare nameservers, or delegate just `allotp` (e.g. a separate
   Cloudflare zone for a subdomain you control). Until then, use the dev quick
   tunnel (§5) — it needs no account DNS.
3. **R2 bucket** (for offsite backups): dashboard → **R2** → create bucket
   `allotp-backups` (region: automatic/en — R2 egress is $0, so restore drills
   are free). Then **Manage R2 API Tokens** → *Create API token* →
   permissions **Object Read & Write**, scoped to `allotp-backups` only →
   copy `Access Key ID` / `Secret Access Key` (shown once) into your secrets
   manager (Doppler/1Password) and into the backup env (`.env.example`
   §"Nightly DB backups"). Note your **Account ID** (R2 overview right
   sidebar) — it's also the host of the R2 endpoint.
4. **GPG key for backups** — pick exactly one (the scripts refuse if both or
   neither is set):
   - *Public-key (preferred)*: on your **laptop** (not the VPS):
     `gpg --full-generate-key` (ded "AllOTP backups" key) →
     `gpg --armor --export <FINGERPRINT> > allotp-backup-pub.asc` →
     import that public key on the VPS (`gpg --import`), set
     `BACKUP_GPG_RECIPIENT=<FINGERPRINT>`. The private key never touches the
     VPS; keep it in 1Password / an offline copy. To restore, the private key
     must be in the keyring of the machine running `restore-db.sh`.
   - *Symmetric (simpler)*: `openssl rand -base64 32 > backup-passphrase.txt`
     (or `gpg --gen-random`), store the passphrase in 1Password, put the file
     on the VPS at `/etc/allotp/backup-passphrase.txt` with `chmod 600`, set
     `BACKUP_GPG_PASSPHRASE_FILE=/etc/allotp/backup-passphrase.txt`.

## 2. Tunnel setup (on the VPS, or wherever cloudflared will run)

```bash
# 0. cloudflared binary — VPS: install the pinned deb/rpm from GitHub
#    releases (cloudflare/cloudflared) or use the pinned Docker image
#    (cloudflare/cloudflared:2026.12.2, see docs/12 §5c snippet).
#    Local Mac already has it: ~/.local/bin/cloudflared
cloudflared --version

# 1. Authenticate (opens a browser; writes ~/.cloudflared/cert.pem)
cloudflared tunnel login

# 2. Create the tunnel — prints the UUID and writes
#    ~/.cloudflared/<TUNNEL_UUID>.json (the credentials file)
cloudflared tunnel create allotp

# 3. Config: copy the template and fill in the UUID (two places: `tunnel:`
#    and `credentials-file:`). Path choice:
#      Docker/compose deploy → ./cloudflared/config.yml  (mounted into the
#          container; credentials-file: /etc/cloudflared/creds/<UUID>.json)
#      bare VM/systemd      → ~/.cloudflared/config.yml
#          (credentials-file: ~/.cloudflared/<UUID>.json)
cp cloudflared/config.yml.example cloudflared/config.yml
$EDITOR cloudflared/config.yml

# 4. DNS — creates a PROXIED (orange-cloud) CNAME
#    allotp.codebyquan.me → <TUNNEL_UUID>.cfargotunnel.com
#    (orange-cloud is what delivers cf-ipcountry to proxy.ts + WAF protection;
#     requires the zone to be on Cloudflare DNS — docs/12 §3)
cloudflared tunnel route dns allotp allotp.codebyquan.me

# 5. Test run (foreground; Ctrl+C to stop):
cloudflared tunnel run --config cloudflared/config.yml allotp
#    expect: "Registered tunnel connection" + "Connected to <region>"
#    from another machine:
curl -sI https://allotp.codebyquan.me/   # 200/302 from the Next.js app
#    dashboard → Networks/Tunnels → allotp should show CONNECTED
```

## 3. Run it permanently

- **Docker/compose (recommended on the VPS):** the `cloudflared` service
  snippet lives in **docs/12 §5c** (mounts `./cloudflared/config.yml` +
  `~/.cloudflared` credentials, `depends_on: web`, pinned image).
- **Bare VM/systemd:** unit file sketch (config path must match §2 step 3):

```ini
# /etc/systemd/system/cloudflared-allotp.service
[Unit]
Description=Cloudflare Tunnel (allotp)
After=network-online.target
Wants=network-online.target

[Service]
User=root
ExecStart=/usr/local/bin/cloudflared tunnel --config /root/.cloudflared/config.yml run allotp
Restart=always
RestartSec=5s

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now cloudflared-allotp
journalctl -u cloudflared-allotp -f
```

## 4. Verify the whole loop

1. `curl -sI https://allotp.codebyquan.me/api/health` → app responds.
2. `cf-ipcountry` reaches the app: in dev, `proxy.ts` reads the header
   directly — `curl -sH 'cf-ipcountry: IR' http://localhost:3000/` should hit
   the geo-block path; through the real tunnel, Cloudflare sets it per request
   (orange-cloud record, §2 step 4).
3. Nightly backup fires: run `scripts/backup-db.sh --dry-run` once manually,
   then confirm the cron entry (docs/12 §5c) and check
   `/var/log/allotp-backup.log` + `aws s3 ls s3://allotp-backups/backups/`.
4. Restore drill once (docs/12 §5c) — a backup you haven't restored is a
   rumor.

## 5. Dev quick tunnel (no account DNS needed, ephemeral)

```bash
~/.local/bin/cloudflared tunnel --url http://localhost:3000
```

Prints a random `https://<random>.trycloudflare.com` URL. Register it in the
**Bachs dashboard** as the webhook URL (and use it for `BETTER_AUTH_URL` /
Turnstile testing) while the Named Tunnel DNS decision is pending. The URL
changes every restart and dies with the process — demos only (docs/12 §3
Option B), never production.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `route dns` fails / no cert | Hostname isn't in a Cloudflare zone (§1 step 2) — quick tunnel instead |
| Tunnel shows DISCONNECTED | Wrong UUID or credentials file; `cloudflared tunnel list`; check `cert.pem` + `<UUID>.json` in `~/.cloudflared` |
| 530 / error 1000 at the edge | Ingress rule hostname mismatch, or `web` unreachable from the cloudflared container (same compose network?) |
| UDP-blocked VPS network | `protocol: auto` falls back to HTTP/2 automatically; no change needed |
| `gpg: encryption failed` in backup | Public-key mode: key not imported (`gpg --list-keys`); symmetric mode: passphrase file missing/unreadable |
| R2 403 | API token scoped to a different bucket, or `R2_ACCOUNT_ID` wrong (endpoint host = `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`) |