import * as Sentry from "@sentry/nextjs";

/**
 * Next.js instrumentation hook (App Router).
 *
 * Registers the Sentry server SDK for the nodejs runtime and the edge SDK
 * for the edge runtime (proxy.ts / middleware). Errors from Server
 * Components, route handlers, and the proxy are captured via onRequestError.
 *
 * Both configs are DSN-gated (no SENTRY_DSN = no-op), so this is inert in
 * dev/CI until a Sentry project is connected.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");

    // P2-3: restore provider circuit-breaker state from Postgres on boot —
    // otherwise every web restart sends a provider already in cooldown three
    // more failures before the in-memory breaker re-opens. (The worker
    // restores its own copy in main.ts.)
    try {
      const { restoreCircuits } = await import("@allotp/providers");
      await restoreCircuits();
    } catch (error) {
      console.error("[instrumentation] restoreCircuits failed:", error);
    }
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

// Capture errors from Server Components, route handlers, middleware/proxy.
export const onRequestError = Sentry.captureRequestError;