import * as Sentry from "@sentry/nextjs";

/**
 * Sentry server-side SDK init (nodejs runtime).
 * Env-flag pattern: inert without NEXT_PUBLIC_SENTRY_DSN (same as Google OAuth gating).
 * DSN belongs to the `allotp-web` Sentry project (shared by client/server/edge).
 */
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
    // Full traces in dev so a verification trace is visible; 10% in production.
    tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
    integrations: [
      // Route-handler console.error/warn output becomes searchable Sentry Logs.
      Sentry.consoleLoggingIntegration({ levels: ["warn", "error"] }),
    ],
  });
}
