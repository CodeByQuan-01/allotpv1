import * as Sentry from "@sentry/nextjs";

/**
 * Sentry server-side SDK init (nodejs runtime).
 * Env-flag pattern: inert without SENTRY_DSN (same as Google OAuth gating).
 */
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
    // Full traces in dev for visibility; 10% in production (volume control).
    tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
  });
}