import * as Sentry from "@sentry/nextjs";

/**
 * Sentry client-side SDK init (browser). Next.js 15+ picks this file up
 * automatically (replaces the old sentry.client.config.ts convention).
 *
 * DSN: NEXT_PUBLIC_SENTRY_DSN — public client key for the `allotp-web`
 * project, inlined into the bundle at build time. Unset = SDK inert.
 */
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    environment: process.env.NODE_ENV,
    // Full traces in dev; 10% in production.
    tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
    integrations: [
      // Session Replay. Defaults mask all text/inputs and block media —
      // required for a wallet/OTP app (no OTP codes or emails leave the tab).
      Sentry.replayIntegration(),
    ],
    // 10% of all sessions + 100% of sessions that hit an error.
    replaysSessionSampleRate: 0.1,
    replaysOnErrorSampleRate: 1.0,
  });
}

// Instruments App Router navigations (client-side transitions).
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
