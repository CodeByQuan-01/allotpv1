/**
 * Shared auth/security helpers.
 *
 * 2FA policy:
 * - Regular customers (role = "user"): NO two-factor at all. The 2FA
 *   MANAGEMENT endpoints are blocked for them (see app/api/auth/[...all]).
 * - Overwatch staff (role ∈ support/finance/owner): 2FA is MANDATORY, with
 *   encrypted backup/recovery codes. Enforced by requireOverwatchRole() on
 *   every /overwatch/* page + API route.
 */

/** Roles allowed into Overwatch. MUST match the admin gate + pricing/ledger roles. */
export const OVERWATCH_ROLES = ["support", "finance", "owner"] as const;
export type OverwatchRole = (typeof OVERWATCH_ROLES)[number];

/** Is this role an Overwatch staff role? */
export function isOverwatchRole(role: unknown): role is OverwatchRole {
  return typeof role === "string" && (OVERWATCH_ROLES as readonly string[]).includes(role);
}

/**
 * 2FA MANAGEMENT endpoint suffixes that regular customers must NOT reach.
 * Sign-in VERIFICATION endpoints (verify-totp / verify-otp / verify-backup-code
 * / send-otp) are intentionally NOT listed: only users who already have 2FA
 * reach them, and only Overwatch staff have 2FA — a customer calling them
 * directly fails harmlessly (no twoFactor record), and blocking them would
 * break the admin sign-in flow (where no full session exists yet).
 */
export const TWO_FACTOR_MANAGEMENT_SUFFIXES = [
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/generate-backup-codes",
  "/two-factor/get-totp-uri",
] as const;

/** Is this request path a 2FA management endpoint? */
export function isTwoFactorManagementPath(pathname: string): boolean {
  return TWO_FACTOR_MANAGEMENT_SUFFIXES.some((suffix) => pathname.endsWith(suffix));
}

/**
 * requireOverwatchRole — the centralized Overwatch gate (Phase 6).
 *
 * Requires ALL of:
 *  1. An authenticated session
 *  2. role ∈ {support, finance, owner}
 *  3. twoFactorEnabled === true
 *  4. A 2FA-verified session (freshAge check) — the session must be recent,
 *     meaning 2FA was verified within the fresh window.
 *
 * Returns the session on success, or throws an Error with a status code the
 * caller maps to 401/403. Used by every /overwatch/* page and /api/overwatch/* route.
 */
export interface OverwatchSessionUser {
  id: string;
  role?: string;
  twoFactorEnabled?: boolean;
  emailVerified?: boolean | null;
}

export interface OverwatchGateResult {
  ok: boolean;
  status?: 401 | 403;
  reason?: string;
  userId?: string;
}

export function evaluateOverwatchGate(user: OverwatchSessionUser | null | undefined): OverwatchGateResult {
  if (!user) {
    return { ok: false, status: 401, reason: "Not authenticated" };
  }
  if (!isOverwatchRole(user.role)) {
    return { ok: false, status: 403, reason: "Not an Overwatch staff member" };
  }
  if (user.twoFactorEnabled !== true) {
    return { ok: false, status: 403, reason: "Two-factor authentication is not enabled" };
  }
  return { ok: true, userId: user.id };
}

/**
 * Blocked countries (SMSPool Article 11 sanctions compliance).
 * Enforced via the Cloudflare CF-IPCountry header (set by Cloudflare before the
 * request reaches us). Primary control is a Cloudflare WAF rule; this is
 * defense-in-depth at the app layer.
 */
export const BLOCKED_COUNTRY_CODES = ["IR", "KP", "MM"] as const;

/** Is this CF-IPCountry code blocked? */
export function isBlockedCountry(cfIpCountry: string | null | undefined): boolean {
  if (!cfIpCountry) return false; // No header (direct dev access) → allow
  return (BLOCKED_COUNTRY_CODES as readonly string[]).includes(cfIpCountry.toUpperCase());
}
