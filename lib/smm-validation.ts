/**
 * Client-side mirror of the backend SMM link validation.
 *
 * Source of truth: packages/providers/src/smm/link.ts
 * (normalizeLink + validatePlatformUrl + DEFAULT_PLATFORM_PATTERNS).
 * Keeping the same rules here lets the order form validate live on blur/input
 * without a round trip — the server still re-validates on POST.
 */

const STRIP_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "igsh",
  "si",
  "fbclid",
];
const STRIP_PARAM_PREFIXES = ["utm_"];

const HOST_ALIASES: Record<string, string> = {
  "twitter.com": "x.com",
  "www.twitter.com": "x.com",
};

export interface SmmPlatformPattern {
  metric: string;
  hosts: string[];
  /** Human platform name for labels / placeholders. */
  platform: string;
  /** Example URL for placeholder hints. */
  example: string;
}

export const DEFAULT_PLATFORM_PATTERNS: SmmPlatformPattern[] = [
  {
    metric: "instagram_followers",
    hosts: ["instagram.com"],
    platform: "Instagram",
    example: "https://www.instagram.com/yourbrand",
  },
  {
    metric: "instagram_likes",
    hosts: ["instagram.com"],
    platform: "Instagram",
    example: "https://www.instagram.com/p/POST_ID",
  },
  {
    metric: "tiktok_followers",
    hosts: ["tiktok.com"],
    platform: "TikTok",
    example: "https://www.tiktok.com/@yourbrand",
  },
  {
    metric: "tiktok_likes",
    hosts: ["tiktok.com"],
    platform: "TikTok",
    example: "https://www.tiktok.com/@yourbrand/video/123",
  },
  {
    metric: "twitter_followers",
    hosts: ["x.com", "twitter.com"],
    platform: "X (Twitter)",
    example: "https://x.com/yourbrand",
  },
  {
    metric: "youtube_subscribers",
    hosts: ["youtube.com", "youtu.be"],
    platform: "YouTube",
    example: "https://www.youtube.com/@yourchannel",
  },
  {
    metric: "telegram_members",
    hosts: ["t.me", "telegram.me"],
    platform: "Telegram",
    example: "https://t.me/yourchannel",
  },
];

export function platformPatternForMetric(
  metric: string,
): SmmPlatformPattern | null {
  return DEFAULT_PLATFORM_PATTERNS.find((p) => p.metric === metric) ?? null;
}

export type SmmLinkCheck =
  | { ok: true; normalized: string }
  | { ok: false; reason: string };

/** Normalize a target URL the same way the backend does. */
export function normalizeSmmLink(rawUrl: string): SmmLinkCheck {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "Enter a full URL, e.g. https://instagram.com/yourname" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "Only https:// links are allowed" };
  }

  let host = parsed.hostname.toLowerCase();
  if (host.startsWith("www.")) {
    host = host.slice(4);
  }
  host = HOST_ALIASES[host] ?? host;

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

  let path = parsed.pathname;
  if (path.length > 1 && path.endsWith("/")) {
    path = path.slice(0, -1);
  }
  const search =
    keptParams.length > 0 ? `?${new URLSearchParams(keptParams).toString()}` : "";
  return { ok: true, normalized: `https://${host}${path}${search}` };
}

/**
 * Validate a link for a metric: strict https, parseable, and host matches the
 * platform pattern (when one exists for the metric).
 */
export function validateSmmLink(rawUrl: string, metric: string): SmmLinkCheck {
  const normalized = normalizeSmmLink(rawUrl);
  if (!normalized.ok) return normalized;

  const pattern = platformPatternForMetric(metric);
  if (!pattern) return normalized;

  let host: string;
  try {
    host = new URL(normalized.normalized).hostname.toLowerCase();
  } catch {
    return { ok: false, reason: "Invalid URL" };
  }
  if (!pattern.hosts.includes(host)) {
    return {
      ok: false,
      reason: `${pattern.platform} links must be on ${pattern.hosts.join(" or ")}`,
    };
  }
  return normalized;
}

/** Pretty metric label — never exposes a provider name. */
const METRIC_LABELS: Record<string, string> = {
  instagram_followers: "Instagram Followers",
  instagram_likes: "Instagram Likes",
  tiktok_followers: "TikTok Followers",
  tiktok_likes: "TikTok Likes",
  twitter_followers: "X (Twitter) Followers",
  youtube_subscribers: "YouTube Subscribers",
  telegram_members: "Telegram Members",
};

export function smmMetricLabel(metric: string): string {
  if (METRIC_LABELS[metric]) return METRIC_LABELS[metric];
  return metric
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
