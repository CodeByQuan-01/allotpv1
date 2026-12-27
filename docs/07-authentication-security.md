## 5. Authentication & Security (Better Auth)

* **Library:** **Better Auth** using Drizzle + Postgres adapter (shares DB with the ledger).
* **Local dev login:** Email + Password only (`Mailpit` at `localhost:8025` for verification/reset emails).
* **Google OAuth:** Wired behind env flag `Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)` so it turns on cleanly at launch with zero refactor.
* **Turnstile:** Better Auth `captcha` plugin with Cloudflare test keys in dev (`1x00000000000000000000AA` / `1x0000000000000000000000000000000AA`).
* **Overwatch Admin Gate:** Require `role ∈ {support, finance, owner}`, **`twoFactorEnabled === true`**, and 2FA-verified session on **every** `/overwatch/*` page and `/api/overwatch/*` route. Render TOTP QR codes locally in-browser.

