/**
 * Money formatting and BigInt amount math for AllOTP.
 *
 * House rule: every amount is integer kobo, serialized as JSON strings
 * (bigint). Never do float math on money — parse to BigInt, compute, then
 * format for display with Intl.NumberFormat (en-NG).
 */

const nairaFormatter = new Intl.NumberFormat("en-NG");

/** Minimum deposit enforced client- and server-side (₦1,000). */
export const MIN_DEPOSIT_NAIRA = 1000n;
export const MIN_DEPOSIT_KOBO = MIN_DEPOSIT_NAIRA * 100n;

/** Processing fee: 1.5% (150 basis points), capped at ₦2,000. */
const FEE_BPS = 150n;
const FEE_CAP_KOBO = 200000n; // ₦2,000

/** Integer division rounded up (both arguments must be non-negative). */
export function divCeil(a: bigint, b: bigint): bigint {
  if (b <= 0n) throw new Error("divCeil: divisor must be positive");
  return (a + b - 1n) / b;
}

/**
 * Format integer kobo as naira, e.g. "203000" → "₦2,030.00".
 * Malformed input falls back to ₦0.00 rather than throwing.
 */
export function formatKobo(kobo: string | bigint): string {
  let value: bigint;
  try {
    value = typeof kobo === "bigint" ? kobo : BigInt(kobo.trim());
  } catch {
    return "₦0.00";
  }
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const naira = abs / 100n;
  const koboPart = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}₦${nairaFormatter.format(naira)}.${koboPart}`;
}

/** Format integer USD cents as dollars, e.g. "203000" → "$2,030.00". */
export function formatUsdCents(cents: string | bigint): string {
  let value: bigint;
  try {
    value = typeof cents === "bigint" ? cents : BigInt(cents.trim());
  } catch {
    return "$0.00";
  }
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const dollars = abs / 100n;
  const centsPart = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}$${nairaFormatter.format(dollars)}.${centsPart}`;
}

/**
 * Parse raw user input as whole naira and return kobo as BigInt.
 * Returns null when the input is empty or not a plain integer.
 */
export function parseNairaToKobo(raw: string): bigint | null {
  const cleaned = raw.replace(/[,\s]/g, "").replace(/^₦/, "");
  if (!/^\d+$/.test(cleaned)) return null;
  return BigInt(cleaned) * 100n;
}

/**
 * Gateway processing fee for a deposit amount, in kobo.
 * 1.5% rounded up, capped at ₦2,000.
 */
export function depositFeeKobo(amountKobo: bigint): bigint {
  if (amountKobo <= 0n) return 0n;
  const fee = divCeil(amountKobo * FEE_BPS, 10000n);
  return fee < FEE_CAP_KOBO ? fee : FEE_CAP_KOBO;
}

/** Amount + processing fee, in kobo. */
export function totalDepositKobo(amountKobo: bigint): bigint {
  return amountKobo + depositFeeKobo(amountKobo);
}