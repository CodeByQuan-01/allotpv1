import { z } from "zod";

/**
 * Shared OTP provider types, Zod schemas, and error taxonomy.
 *
 * Every provider sits behind the OtpProvider interface with a 10s timeout,
 * Zod response validation, and feature flag PROVIDER_MODE_<NAME>=mock|live_test|live.
 */

export const OTP_TIMEOUT_MS = 10_000;

export type OtpProviderName = "herosms" | "tigersms" | "smspool";

/** Tier labels (OTP-A → OTP-B → OTP-C), strictly pre-dispatch waterfall order. */
export const OTP_WATERFALL: OtpProviderName[] = ["herosms", "tigersms", "smspool"];

export type ProviderMode = "mock" | "live_test" | "live";

export function getProviderMode(name: OtpProviderName): ProviderMode {
  const envKey = `PROVIDER_MODE_${name.toUpperCase()}`;
  const mode = process.env[envKey];
  if (mode === "mock" || mode === "live_test" || mode === "live") return mode;
  return "mock"; // default: mock (zero real USD spent)
}

/**
 * Typed provider errors. Switch on `type`, never on message text.
 * SMSPool error types per OpenAPI 3.0.3 spec cross-reference.
 */
export class ProviderError extends Error {
  constructor(
    public readonly type: ProviderErrorType,
    message: string,
    public readonly httpStatus?: number,
    public readonly provider?: OtpProviderName,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export type ProviderErrorType =
  // Network / infrastructure
  | "network_error"
  | "timeout"
  | "server_error" // 5xx
  // SMSPool typed errors
  | "MISSING_PARAMETER"
  | "INVALID_PARAMETER"
  | "INVALID_POOL"
  | "INVALID_KEY"
  | "API_KEY_SCOPE"
  | "RATE_LIMITED"
  | "IDEMPOTENCY_IN_PROGRESS"
  | "OUT_OF_STOCK"
  | "PRICE_NOT_FOUND"
  | "BALANCE_ERROR"
  // HeroSMS / Tiger SMS plain-text tokens
  | "NO_NUMBERS"
  | "NO_BALANCE"
  | "BAD_COUNTRY"
  | "EARLY_CANCEL_DENIED"
  | "STATUS_WAIT_CODE"
  // Generic
  | "unknown";

/** Errors that should trigger the circuit breaker (3 consecutive → cooldown). */
export const CIRCUIT_BREAKER_ERROR_TYPES: ReadonlySet<ProviderErrorType> = new Set([
  "network_error",
  "timeout",
  "server_error",
]);

/** Errors that mean "try the next provider in the waterfall" (pre-dispatch only). */
export const FAILOVER_ERROR_TYPES: ReadonlySet<ProviderErrorType> = new Set([
  "NO_NUMBERS",
  "NO_BALANCE",
  "OUT_OF_STOCK",
  "PRICE_NOT_FOUND",
  "BALANCE_ERROR",
  "network_error",
  "timeout",
  "server_error",
]);

export interface BuyNumberParams {
  /** Numeric country code (Tiger SMS: country=any returns BAD_COUNTRY). */
  country: number;
  /** Service/app identifier (provider-specific). Used when servicesByProvider is absent. */
  service: string;
  /**
   * Per-provider service IDs for the SAME app (they differ across HeroSMS /
   * Tiger SMS / SMSPool). The waterfall picks the entry for the tier it is
   * dispatching to; falls back to `service` when a tier has no mapping.
   */
  servicesByProvider?: Partial<Record<OtpProviderName, string>>;
  /** Max price in provider minor units (USD cents for all OTP providers). */
  maxPriceMinor?: number;
  /** Request quantity (SMSPool: 1–20 whole number). */
  quantity?: number;
}

export interface BoughtNumber {
  provider: OtpProviderName;
  /** Provider-side order id. */
  orderId: string;
  phoneNumber: string;
  /** Actual cost in integer USD cents (SMSPool: cost_in_cents; HeroSMS/Tiger: price). */
  costMinor: number;
}

export type OrderStatus =
  | "pending" // waiting for SMS
  | "received" // code arrived
  | "expired" // no code before expiry
  | "refunded" // cancelled + refunded
  | "cancelled" // cancelled, no refund (code already arrived)
  | "failed";

export interface OrderStatusResult {
  provider: OtpProviderName;
  orderId: string;
  status: OrderStatus;
  /** OTP code if received. */
  code?: string;
  /** Raw SMS text if provided. */
  fullSms?: string;
}

export interface CancelResult {
  provider: OtpProviderName;
  orderId: string;
  /**
   * SMSPool critical trap: both refunded AND archived cancels return HTTP 200
   * with success: 1. Always inspect `action`:
   * - "refunded" → cancelled and refunded
   * - "archived" → code had already arrived; NO refund issued
   */
  action?: "refunded" | "archived";
  refunded: boolean;
  /** True if provider says "cannot be cancelled yet" — retry with 15s/30s/60s backoff. */
  retryLater?: boolean;
}

export interface BalanceResult {
  provider: OtpProviderName;
  currency: "usd";
  /** Integer USD cents. SMSPool returns "5.00" string — parse cleanly, never float. */
  balanceMinor: number;
  fetchedAt: Date;
}

export interface OtpProvider {
  readonly name: OtpProviderName;
  readonly mode: ProviderMode;

  getBalance(): Promise<BalanceResult>;
  buyNumber(params: BuyNumberParams): Promise<BoughtNumber>;
  getStatus(orderId: string): Promise<OrderStatusResult>;
  cancel(orderId: string): Promise<CancelResult>;
}

/** Statuses whose Response must be constructed with a null body (fetch spec). */
const NULL_BODY_STATUSES: ReadonlySet<number> = new Set([101, 204, 205, 304]);

/**
 * Wrap a fetch call with a hard timeout that covers the FULL response
 * consumption — headers AND body.
 *
 * P2-7: the abort timer used to be cleared once HEADERS arrived, so a server
 * that sends headers then stalls (slow-body response) hung the caller forever
 * and pinned a worker tick. The body is now read INSIDE the guarded scope; an
 * AbortError during the body read maps to "timeout" via the existing catch.
 *
 * The buffered text is returned as a synthesized Response. All callers read
 * .text()/.json() or check .ok/.status — buffered text preserves both.
 * `content-encoding` and `content-length` are STRIPPED: the buffered text is
 * already DECODED, and keeping gzip/br headers (or a stale length) breaks
 * downstream .json()/.text() handling.
 *
 * NOTE: provider responses here are small JSON payloads. The ~20MB SMSPool
 * /request/pricing endpoint is intentionally NOT used anywhere in this codebase
 * (audit-verified), so buffering the full body is safe.
 *
 * Timeouts count toward the circuit breaker (network_error / timeout / server_error).
 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = OTP_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    // Read the body while the timeout is still armed (P2-7).
    const text = await response.text();
    const headers = new Headers(response.headers);
    headers.delete("content-encoding");
    headers.delete("content-length");
    return new Response(NULL_BODY_STATUSES.has(response.status) ? null : text, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new ProviderError("timeout", `Request to ${url} timed out after ${timeoutMs}ms`, undefined);
    }
    throw new ProviderError("network_error", `Network error calling ${url}: ${String(error)}`, undefined);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Read a response, classifying 5xx as server_error (circuit-breaker eligible).
 * Never trust res.ok alone for SMSPool — check BOTH !res.ok AND data.success === 0.
 */
export async function readJsonResponse(response: Response, provider: OtpProviderName): Promise<unknown> {
  if (response.status >= 500) {
    throw new ProviderError("server_error", `Provider ${provider} returned ${response.status}`, response.status, provider);
  }
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    // Gateway errors can return plain-text strings — return raw text for caller to parse
    return { __rawText: text, httpStatus: response.status };
  }
}

// ---------------------------------------------------------------------------
// Zod schemas — validate response shape; never assume 200 OK means JSON
// ---------------------------------------------------------------------------

/** SMSPool v2 purchase response: { success, orders, failed, message } (+ auto_country). */
export const smspoolPurchaseOrderSchema = z.object({
  id: z.number(),
  cost: z.string(),
  cost_in_cents: z.number().int(),
  phone_number: z.string().optional(),
  status: z.number().optional(),
});

export const smspoolPurchaseResponseSchema = z.object({
  success: z.number(),
  orders: z.array(smspoolPurchaseOrderSchema).optional(),
  failed: z.array(z.unknown()).optional(),
  message: z.string().optional(),
  auto_country: z.string().optional(),
  type: z.string().optional(),
});

/** SMSPool cancel result: inspect `action`, never message text. */
export const smspoolCancelResultSchema = z.object({
  orderid: z.number().optional(),
  success: z.number().optional(),
  action: z.enum(["refunded", "archived"]).optional(),
  message: z.string().optional(),
  type: z.string().optional(),
});

/** SMSPool balance: { "balance": "5.00" } — USD string, parse to integer cents cleanly. */
export const smspoolBalanceSchema = z.object({
  balance: z.string(),
});

/** Parse a USD string like "5.00" to integer cents without float drift. */
export function parseUsdStringToCents(usd: string): number {
  const cleaned = usd.trim();
  const match = cleaned.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) {
    throw new ProviderError("unknown", `Cannot parse USD string: ${usd}`);
  }
  const dollars = BigInt(match[1]);
  const centsPart = match[2] ?? "0";
  const cents = BigInt(centsPart.padEnd(2, "0").slice(0, 2));
  return Number(dollars * 100n + cents);
}

/** HeroSMS getBalance V2 response. */
export const herosmsBalanceSchema = z.object({
  balance: z.union([z.string(), z.number()]),
});

/** Tiger SMS getStatusV2 JSON response. */
export const tigersmsStatusV2Schema = z.object({
  status: z.number(),
  code: z.string().optional(),
});
