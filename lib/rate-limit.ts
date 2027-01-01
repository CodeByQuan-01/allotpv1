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

  const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

  // P2-6 (mistake-hunt): CHECK-then-CONSUME. The old code incremented before
  // deciding, so every rejected (429) request inflated the bucket — on shared
  // CGNAT IPs (common in Nigeria) one throttled user burned the whole NAT's
  // quota for the window. Rejections now leave the count untouched.
  if (bucket.count >= limit) {
    return { ok: false, remaining: 0, retryAfterSec };
  }
  bucket.count += 1;

  return {
    ok: true,
    remaining: Math.max(0, limit - bucket.count),
    retryAfterSec,
  };
}

/**
 * Client IP for rate-limit buckets (M-5, DAST 2026-12-29).
 *
 * Trust order = authoritative platform headers FIRST:
 *   1. cf-connecting-ip        — set by the Cloudflare edge (authoritative
 *                                behind the CF tunnel; clients CANNOT spoof it
 *                                through CF)
 *   2. x-vercel-forwarded-for  — set by Vercel's edge (platform-managed)
 *   3. x-forwarded-for         — LAST RESORT (generic proxies / local dev).
 *                                Its first entry is client-controllable, so it
 *                                must never outrank the platform headers —
 *                                rotating XFF used to defeat per-IP buckets.
 */
export function clientIp(headers: Headers): string {
  const cf = headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const vercel = headers.get("x-vercel-forwarded-for");
  if (vercel) return vercel.split(",")[0].trim();
  const xff = headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "unknown";
}
