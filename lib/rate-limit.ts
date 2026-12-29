/**
 * Simple in-memory fixed-window rate limiter, keyed by user id or client IP.
 *
 * Docs §4.5 requires rate-limiting /api/orders and /api/deposits per user and
 * IP. NOTE: in-memory state is per-instance — correct for the single Azure VM
 * and local dev. On serverless (Vercel) with multiple ephemeral instances the
 * limit is best-effort; swap the store for Redis/Upstash when scaling (the
 * surface is tiny, so it's a drop-in change).
 */

const DEFAULT_WINDOW_MS = 60_000;
const buckets = new Map<string, { count: number; resetAt: number }>();

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
}

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number = DEFAULT_WINDOW_MS,
): RateLimitResult {
  const now = Date.now();

  // Lazy cleanup when the map grows (avoids a serverless-unfriendly timer).
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (now >= v.resetAt) buckets.delete(k);
  }

  let bucket = buckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;

  return {
    ok: bucket.count <= limit,
    remaining: Math.max(0, limit - bucket.count),
    retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}

/** Best-effort client IP from proxy headers (Vercel / Cloudflare / generic). */
export function clientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return (
    headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() ||
    headers.get("cf-connecting-ip") ||
    "unknown"
  );
}
