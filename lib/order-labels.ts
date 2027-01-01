/**
 * Pure display helpers for order surfaces (client-safe, no server imports).
 * Reason codes are mapped to plain English — raw codes are never primary UI.
 */

const REASON_LABELS: Record<string, string> = {
  no_sms_received: "No SMS received",
  otp_expired: "Code expired",
  user_canceled: "Canceled by you",
  provider_error: "Number unavailable",
  out_of_stock: "Out of stock",
  price_guard_exceeded: "Price changed before purchase",
  smm_canceled: "Canceled — full refund",
  smm_partial: "Partially delivered — partial refund",
  admin_manual_refund: "Refunded by support",
};

function humanizeCode(code: string): string {
  return code
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/** Plain-English label for a backend reason code (null when absent). */
export function reasonCodeLabel(code: string | null | undefined): string | null {
  if (!code) return null;
  return REASON_LABELS[code] ?? humanizeCode(code);
}

/** "12 Dec 2026, 14:05" style timestamp for client-rendered tables. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** Short date without time, e.g. "12 Dec 2026". */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

/**
 * Truncate a long reference id for display ("a1b2c3d4…"). Callers render the
 * full id in a title attribute or visually hidden text when needed.
 */
export function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

/**
 * Format an elapsed duration for live wait timers ("45s", "1m 20s", "1h 05m").
 * Negative or non-finite input clamps to "0s".
 */
export function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(
    0,
    Math.floor((Number.isFinite(ms) ? ms : 0) / 1000),
  );
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  if (totalSeconds >= 60) {
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  return `${seconds}s`;
}

const quantityFormatter = new Intl.NumberFormat("en-NG");

/**
 * Format a bigint-serialized quantity with thousands separators
 * ("1000" → "1,000"). Malformed input falls back to the raw string.
 */
export function formatQuantity(quantity: string | bigint): string {
  try {
    const value =
      typeof quantity === "bigint" ? quantity : BigInt(quantity.trim());
    return quantityFormatter.format(value);
  } catch {
    return typeof quantity === "string" ? quantity : "0";
  }
}

/** True when an integer-kobo string parses to a positive amount. */
export function isPositiveKobo(kobo: string | null | undefined): boolean {
  if (!kobo) return false;
  try {
    return BigInt(kobo.trim()) > 0n;
  } catch {
    return false;
  }
}
