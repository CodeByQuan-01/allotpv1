import * as Sentry from "@sentry/nextjs";

/**
 * Sentry edge SDK init (edge runtime — proxy.ts geo-block + middleware).
 * Env-flag pattern: inert without SENTRY_DSN.
 */
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
    tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
  });
}