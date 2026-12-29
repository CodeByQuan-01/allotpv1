import * as Sentry from "@sentry/node";

/**
 * Sentry init for the worker — MUST be imported before any other module
 * (Sentry v8+ requirement: init before other imports so auto-instrumentation
 * hooks land). Imported as the first line of main.ts.
 *
 * Env-flag pattern: inert without SENTRY_DSN.
 *
 * NOTE: @sentry/node's default integrations already register
 * uncaughtException / unhandledRejection capture — main.ts's process handlers
 * only LOG (they must not call captureException again, or events duplicate).
 */
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment:
      process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? "development",
    // 100% locally (so a test trace is visible); 10% in production.
    tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
    integrations: [
      // Worker failures are logged with console.error/warn → Sentry Logs.
      Sentry.consoleLoggingIntegration({ levels: ["warn", "error"] }),
    ],
  });
  console.log("[sentry] worker error tracking enabled");
}