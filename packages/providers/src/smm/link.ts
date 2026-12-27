/**
 * Strict link validation + normalization for SMM orders.
 *
 * Neither panel strictly validates target links (invalid strings can be
 * accepted and charged). We validate strict https:// + platform-specific URL
 * patterns and reject duplicate active orders on the same normalized URL +
 * metric (overlapping orders are non-refundable).
 *
 * Normalization rules (from AGENTS.md §4.5):
 * - lowercase host
 * - strip www.
 * - strip utm_* / igsh / si / fbclid query params
 * - strip trailing slash
 * - alias twitter.com → x.com
 */

/** Query params to strip during normalization. */
const STRIP_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "igsh", "si", "fbclid"];
const STRIP_PARAM_PREFIXES = ["utm_"];

/** Platform hosts → canonical host (aliases). */
const HOST_ALIASES: Record<string, string> = {
  "twitter.com": "x.com",
  "www.twitter.com": "x.com",
};

export interface NormalizedLink {
  ok: boolean;
  normalized: string;
  reason?: string;
}

/**
 * Normalize a target URL for overlap detection.
 * Returns { ok: false, reason } for invalid/non-https links.
 */
export function normalizeLink(rawUrl: string): NormalizedLink {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, normalized: rawUrl, reason: "Invalid URL" };
  }

  // Strict https:// only
  if (parsed.protocol !== "https:") {
    return { ok: false, normalized: rawUrl, reason: "Only https:// URLs are allowed" };
  }

  // Lowercase host
  let host = parsed.hostname.toLowerCase();

  // Strip www.
  if (host.startsWith("www.")) {
    host = host.slice(4);
  }

  // Apply host aliases (twitter.com → x.com)
  host = HOST_ALIASES[host] ?? host;

  // Rebuild with lowercase host
  let normalizedHost = host;

  // Strip tracking query params
  const keptParams: Array<[string, string]> = [];
  for (const [key, value] of parsed.searchParams.entries()) {
    const lowerKey = key.toLowerCase();
    const isStripped =
      STRIP_PARAMS.includes(lowerKey) ||
      STRIP_PARAM_PREFIXES.some((prefix) => lowerKey.startsWith(prefix));
    if (!isStripped) {
      keptParams.push([key, value]);
    }
  }

  // Rebuild URL
  let path = parsed.pathname;
  // Strip trailing slash (but keep root "/")
  if (path.length > 1 && path.endsWith("/")) {
    path = path.slice(0, -1);
  }

  const search = keptParams.length > 0 ? `?${new URLSearchParams(keptParams).toString()}` : "";
  const normalized = `https://${normalizedHost}${path}${search}`;

  return { ok: true, normalized };
}

/**
 * Platform-specific URL pattern validation.
 * Each SMM metric targets a specific platform; validate the URL matches.
 */
export interface PlatformPattern {
  /** Metric this pattern applies to (e.g., "instagram_followers"). */
  metric: string;
  /** Hostnames allowed for this metric. */
  hosts: string[];
  /** Optional path prefix requirement. */
  pathPrefix?: string;
}

/** Default platform patterns for common SMM metrics. */
export const DEFAULT_PLATFORM_PATTERNS: PlatformPattern[] = [
  { metric: "instagram_followers", hosts: ["instagram.com"], pathPrefix: "/" },
  { metric: "instagram_likes", hosts: ["instagram.com"], pathPrefix: "/" },
  { metric: "tiktok_followers", hosts: ["tiktok.com"], pathPrefix: "/" },
  { metric: "tiktok_likes", hosts: ["tiktok.com"], pathPrefix: "/" },
  { metric: "twitter_followers", hosts: ["x.com", "twitter.com"], pathPrefix: "/" },
  { metric: "youtube_subscribers", hosts: ["youtube.com", "youtu.be"], pathPrefix: "/" },
  { metric: "telegram_members", hosts: ["t.me", "telegram.me"], pathPrefix: "/" },
];

/**
 * Validate a URL matches the platform pattern for a given metric.
 * Returns { ok: true } or { ok: false, reason }.
 */
export function validatePlatformUrl(
  rawUrl: string,
  metric: string,
  patterns: PlatformPattern[] = DEFAULT_PLATFORM_PATTERNS,
): { ok: boolean; reason?: string } {
  const normalized = normalizeLink(rawUrl);
  if (!normalized.ok) {
    return { ok: false, reason: normalized.reason };
  }

  const pattern = patterns.find((p) => p.metric === metric);
  if (!pattern) {
    // No pattern for this metric — allow any https URL
    return { ok: true };
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized.normalized);
  } catch {
    return { ok: false, reason: "Invalid URL after normalization" };
  }

  const host = parsed.hostname.toLowerCase();
  if (!pattern.hosts.includes(host)) {
    return {
      ok: false,
      reason: `URL host ${host} does not match expected hosts for ${metric}: ${pattern.hosts.join(", ")}`,
    };
  }

  if (pattern.pathPrefix && !parsed.pathname.startsWith(pattern.pathPrefix)) {
    return {
      ok: false,
      reason: `URL path does not match expected prefix for ${metric}`,
    };
  }

  return { ok: true };
}

/**
 * Check for overlapping orders: same normalized URL + metric with an active
 * (non-terminal) order. Overlapping orders are non-refundable, so we reject
 * them at order creation.
 */
export function isTerminalStatus(status: string): boolean {
  return ["completed", "partial", "canceled", "refunded", "released"].includes(
    status.toLowerCase(),
  );
}
