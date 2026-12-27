import { createAuthClient } from "better-auth/client";

/**
 * Better Auth browser client. Same-origin by default, so all calls go to
 * `/api/auth/*` (see `app/api/auth/[...]/route.ts`). The session is
 * cookie-based — no token handling needed.
 *
 * Customer 2FA is intentionally NOT wired here (skipped for now); admins get
 * it via the Overwatch gate in Phase 6.
 */
export const authClient = createAuthClient();