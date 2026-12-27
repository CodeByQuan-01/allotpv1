/**
 * Shared mapping from Better Auth / captcha error codes to plain-English
 * messages for auth screens. Keep messages user-facing — never leak internal
 * provider details.
 */

const CAPTCHA_ERROR_CODES = new Set([
  "VERIFICATION_FAILED",
  "MISSING_RESPONSE",
  "SERVICE_UNAVAILABLE",
  "MISSING_SECRET_KEY",
  "UNKNOWN_ERROR",
]);

export function isCaptchaError(error: { code?: string | null } | null | undefined): boolean {
  return !!error?.code && CAPTCHA_ERROR_CODES.has(error.code);
}

export function getAuthErrorMessage(
  error: { code?: string | null; message?: string | null } | null | undefined,
  fallback = "Something went wrong. Please try again.",
): string {
  switch (error?.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "Incorrect email or password.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "An account with this email already exists. Try signing in instead.";
    case "EMAIL_NOT_VERIFIED":
      return "Please verify your email address first.";
    case "INVALID_TOKEN":
      return "That link is invalid or has expired. Please request a new one.";
    case "RESET_PASSWORD_DISABLED":
      return "Password reset is not available right now. Please try again later.";
    case "RATE_LIMIT_EXCESSIVE":
      return "Too many attempts. Please wait a moment and try again.";
    default:
      if (isCaptchaError(error)) {
        return "Captcha check failed. Please try again.";
      }
      return error?.message || fallback;
  }
}