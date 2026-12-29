import Link from "next/link";

/**
 * Shown when an Overwatch API call returns 401/403 — the session expired or
 * the user lost staff role / 2FA since the page loaded.
 */
export function AuthExpiredNotice() {
  return (
    <div
      role="alert"
      className="rounded-lg border border-red-900/60 bg-red-950/40 px-4 py-3 text-sm text-red-300"
    >
      Session expired or not authorized.{" "}
      <Link
        href="/sign-in?callbackURL=/overwatch"
        className="font-medium underline underline-offset-2 hover:text-red-200"
      >
        Sign in again
      </Link>
    </div>
  );
}
