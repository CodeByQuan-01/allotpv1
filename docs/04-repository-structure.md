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

