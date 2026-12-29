import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const nextConfig: NextConfig = {
  // Standalone output for the VPS/Dokploy Docker image (docs/12 §5):
  // `next build` emits .next/standalone with a minimal server.js + traced
  // node_modules → ~150MB image instead of 1GB+. Vercel ignores this option
  // (it uses its own builder), so it's safe to keep here.
  output: "standalone",
  // L-1 (DAST 2026-12-29): stop advertising the framework on every response.
  poweredByHeader: false,
  // L-1: baseline security headers on every route. NOTE: no CSP yet — a wrong
  // policy breaks Turnstile/inline scripts; add it at the Cloudflare edge or
  // after testing the full auth + order flow against it (docs/11 §6 launch).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains",
          },
        ],
      },
    ];
  },
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Sentry Next.js integration: source-map upload happens during `next build`
// when SENTRY_AUTH_TOKEN is set (CI/Docker build arg — never committed).
// Without the token the build still succeeds; stack traces in production stay
// minified until the token is provided (docs: Sentry sourcemaps).
export default withSentryConfig(nextConfig, {
  org: "codebyquan",
  project: "allotp-web",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  widenClientFileUpload: true,
});
