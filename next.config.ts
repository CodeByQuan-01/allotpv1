import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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

export default nextConfig;
