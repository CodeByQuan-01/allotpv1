import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import {
  evaluateOverwatchGate,
  type OverwatchSessionUser,
} from "@/lib/auth-security";

/**
 * requireOverwatchRole — the centralized Overwatch admin gate (Phase 6).
 *
 * Every /overwatch/* page and /api/overwatch/* route MUST call this first.
 * It enforces (docs §5):
 *   1. Authenticated session
 *   2. role ∈ {support, finance, owner}
 *   3. twoFactorEnabled === true
 *
 * Returns the userId on success, or a ready-to-return 401/403 NextResponse.
 *
 * Note on "2FA-verified session": better-auth does not issue a full session to
 * a 2FA-enabled user until they verify TOTP/OTP/backup-code at sign-in, so a
 * valid session for a twoFactorEnabled user is inherently 2FA-verified. For
 * extra-sensitive operations, layer better-auth's sensitive-session (freshAge)
 * middleware on top.
 */
export async function requireOverwatch(
  req: Request,
): Promise<{ ok: true; userId: string } | { ok: false; response: NextResponse }> {
  const session = await auth.api.getSession({ headers: req.headers });
  const user = session?.user as OverwatchSessionUser | undefined;
  const gate = evaluateOverwatchGate(user);

  if (!gate.ok) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: gate.reason ?? "Forbidden" },
        { status: gate.status ?? 403 },
      ),
    };
  }

  return { ok: true, userId: gate.userId! };
}
