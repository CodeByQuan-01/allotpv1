# Backend Issues Blocking Frontend Verification

> Raised by frontend (Quan) on Dec 27, 2026. Workflow: describe → backend fixes →
> Quan says "recheck" → frontend verifies live and removes the item.
> Do not remove an item without a live re-test.

## ✅ ALL CLEAR — Dec 28, 2026 recheck

Every item below was verified fixed and removed:

1. **`user.emailVerified` timestamp → boolean** — FIXED. Verified live:
   sign-up 200 (with `emailVerified: false` in the response), sign-in gate
   (`EMAIL_NOT_VERIFIED` 403 before verification), verify-email 200,
   sign-in 200 + session, get-session, sign-out, duplicate sign-up returns the
   anti-enumeration synthetic 200 (correct for `requireEmailVerification: true`).
   Full password-reset loop also verified via `scripts/probe-reset.ts`
   (request → token → reset → sign in with new password).
2. **`force-dynamic` removal from API routes** — acknowledged; build green.
3. **`middleware.ts` → `proxy.ts`** — FIXED (proxy.ts in place, middleware.ts
   deleted; deprecation warning gone).

## Notes discovered during recheck (frontend action taken, no backend change needed)

- **Email links route through Better Auth's API, not the site pages.**
  `ctx.context.baseURL` includes the `/api/auth` base path, so verification and
  reset emails link to `<origin>/api/auth/verify-email?token=…&callbackURL=…`
  and `<origin>/api/auth/reset-password/<token>?callbackURL=…`. Those API routes
  validate, then redirect the browser to the site page with `?token=` /
  `?error=` appended. Frontend updated to match:
  - sign-up now sends `callbackURL=<origin>/verify-email?verified=1`
  - forgot-password now sends `redirectTo=<origin>/reset-password`
  - `/reset-password` is now a query-param page (the old `[token]` path route
    was never reachable from the email link and has been removed)
  - `/verify-email` handles `?verified=1`, `?error=<code>`, and direct `?token=`
- **Verification tokens are stateless JWTs** (signed with `BETTER_AUTH_SECRET`) —
  they are NOT rows in the `verification` table (only password-reset tokens are).
  Dev helper: `scripts/mint-verify-token.ts <email>` mints a valid token for
  testing without email delivery.
- **Stale dev-server module state:** a long-running `next dev` can serve an old
  `lib/auth.ts` (observed: `RESET_PASSWORD_DISABLED` while the file on disk had
  the hook and a standalone instance worked). Restart `next dev` after backend
  edits to `lib/auth.ts` / `packages/db` before retesting.