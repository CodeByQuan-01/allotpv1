import { z } from "zod";
import {
  type OtpProviderName,
  type ProviderMode,
  ProviderError,
  fetchWithTimeout,
  getProviderMode,
  parseUsdStringToCents,
  OTP_TIMEOUT_MS,
} from "./types";

/**
 * SMSPool long-term number rentals (RentProvider).
 *
 * All long-term rentals route to SMSPool (OTP-C) by default:
 * multi-day / extended number rentals so customers can receive MULTIPLE SMS
 * messages on the same number over a rental window (1–30+ days).
 *
 * Wire shapes follow the SMSPool native REST API (cross-referenced against the
 * OpenAPI 3.0.3 spec + the official SDK type definitions):
 * - Catalog items use an uppercase `ID` field and 0/1 refund flags.
 * - Unix timestamps (seconds) for expiry; vendor datetime strings elsewhere.
 * - Money is USD strings to two decimals — parsed to integer cents only.
 *
 * Critical quirks (docs/05-provider-adapters.md §"Long-Term Number Rentals"):
 * - `POST /rental/service_price` returns HTTP 200 `{ success: 0 }` errors —
 *   never trust res.ok alone; check BOTH !res.ok AND data.success === 0.
 * - `POST /purchase/rental` requires an `Idempotency-Key` header (order UUID);
 *   retries within 24h replay the original response (Idempotent-Replay: true),
 *   concurrent repeats return 409 IDEMPOTENCY_IN_PROGRESS.
 * - `/rental/retrieve_messages` and `/rental/retrieve_status` are cached 3s
 *   per rental upstream — this adapter enforces a client-side minimum 3000ms
 *   interval per rental code (see RENTAL_MESSAGES_MIN_INTERVAL_MS).
 * - `/rental/reset` returns 400 for rental types that don't support resets.
 */

const SMSPOOL_LIVE_URL = "https://api.smspool.net";
// Read at call time (not import time) so tests can point at ephemeral ports.
function smspoolMockUrl(): string {
  return process.env.SMSPOOL_MOCK_URL ?? "http://localhost:9103";
}

/**
 * SMSPool caches /rental/retrieve_messages for 3 seconds per rental. The
 * adapter enforces a minimum 3000ms interval between upstream calls per
 * rental code; calls inside the window are served from a client-side cache
 * (result.cached === true) so callers can never violate the provider cache.
 */
export const RENTAL_MESSAGES_MIN_INTERVAL_MS = 3_000;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Rental product type: 0 = non-extendable, 1 = extendable. */
export type RentalType = 0 | 1;

/**
 * Per-product refund metadata from POST /rental/retrieve_all (MANDATORY to
 * persist — docs/05 §Ledger & Billing Rules for Rentals).
 */
export interface RentalRefundMetadata {
  /** 1 = refundable via /rental/refund; 0 = never refundable. */
  isRefundable: 0 | 1;
  /** Hours after purchase within which a user_canceled refund is allowed (0 if non-refundable). */
  refundWithinHours: number;
  /** Minimum duration (days) eligible for refund (0 = no floor). */
  refundMinDays: number;
}

export interface RentalServiceRow {
  id: string;
  name: string;
  pool: number;
}

export interface RentalCatalogRow extends RentalRefundMetadata {
  id: string;
  name: string;
  region: string;
  tag: string;
  pool: number;
  priority: number;
  /** Duration → total price in integer USD cents ({"1": 150, "7": 700, ...}). */
  pricingMinor: Record<string, number>;
  /** Raw USD strings exactly as returned by the API (kept for audit/debug). */
  pricingUsd: Record<string, string>;
  /**
   * Parsed `single_service`: a JSON string for single-service products,
   * null otherwise (parse failures degrade to null — see parseSingleService).
   */
  singleService: RentalServiceRow | null;
  /** Parsed `single_service_extend`: JSON string for single-service extendable products, null otherwise. */
  singleServiceExtend: RentalServiceRow | null;
  /** The catalog `type` this row was fetched with (0 or 1). */
  type: RentalType;
}

export interface RentalPricingMaps {
  /** Duration → total price (integer USD cents). */
  pricingMinor: Record<string, number>;
  pricingUsd: Record<string, string>;
  /** Duration → extension price (integer USD cents); only type=1 products have extend pricing. */
  extendMinor: Record<string, number>;
  extendUsd: Record<string, string>;
}

export interface RentalStockResult {
  provider: OtpProviderName;
  /** Numbers available for this product/duration (optionally per-service). */
  count: number;
}

export interface RentalServicePriceResult {
  provider: OtpProviderName;
  id: string;
  serviceId?: string;
  days: number;
  priceUsd: string;
  priceMinor: number;
}

export interface PurchaseRentalParams {
  /** Rental product id (from getRentalCatalog). */
  id: string | number;
  /** Rental duration in days (positive integer; must exist in the product pricing map). */
  days: number;
  /** Service/app id — required only for multi-service products. */
  serviceId?: string | number;
  /** create_token=1 → token-mode purchase (ignores response shaping). */
  createToken?: boolean;
  city?: string;
  state?: string;
  zipcode?: string;
  /**
   * Caller's order UUID — MANDATORY. Sent as the Idempotency-Key header on
   * /purchase/rental; retries within 24h replay the original response
   * (Idempotent-Replay: true) without buying twice.
   */
  idempotencyKey: string;
}

export interface RentalPurchaseResult {
  provider: OtpProviderName;
  rentalCode: string;
  phoneNumber: string;
  days: number;
  /** Expiry from the API `expiry` unix timestamp (seconds). */
  expiresAt: Date;
  /**
   * Integer USD cents. Present when the response carries cost_in_cents/cost
   * (the mock and newer API do). ASSUMPTION: the live /purchase/rental
   * response may omit cost fields entirely — when absent, compute the cost
   * with rentalCostMinor() against the catalog pricing map instead.
   */
  costMinor?: number;
  message?: string;
}

export interface ActiveRentalRow {
  rentalCode: string;
  phoneNumber: string;
  /** Rental product id. */
  rentalId: string;
  countryName: string;
  state: string;
  /** 0 = non-extendable, 1 = extendable. */
  type: number;
  source: number;
  expiresAt: Date;
}

export interface RentalAuditEntry {
  id: string;
  /** Vendor action verb: "purchase" | "extend" | "refund" | "reset" | ... */
  action: string;
  costUsd: string;
  /** Integer USD cents; undefined when the cost string is unparseable. */
  costMinor?: number;
  rentalCode: string;
  /** Vendor datetime string as returned. */
  timestamp: string;
  occurredAt: Date;
}

export interface RentalInfoRow {
  rentalCode: string;
  phoneNumber: string;
  rentalId: string;
  countryName: string;
  serviceId: string;
  serviceName: string;
  /** 0 = non-extendable, 1 = extendable. */
  type: number;
  source: number;
  autoExtend: boolean;
  /** Upstream's current refundability flag for this rental. */
  refundable: boolean;
  priceUsd: string;
  /** Integer USD cents; undefined when the price string is unparseable. */
  priceMinor?: number;
  expiresAt: Date;
}

export interface RentalMessageRow {
  id: string;
  /**
   * Raw SMS text (same content as the rental.sms webhook `full_sms` — there
   * is NO pre-extracted code field; run AllOTP's OTP regex locally).
   */
  message: string;
  sender: string;
  /** Vendor datetime string as returned. */
  timestamp: string;
  /** Parsed from the vendor timestamp; epoch when unparseable. */
  receivedAt: Date;
}

export interface RentalMessagesResult {
  provider: OtpProviderName;
  rentalCode: string;
  messages: RentalMessageRow[];
  /**
   * True when served from the client-side 3s cache (no upstream call made).
   * The provider caches /rental/retrieve_messages for 3s per rental; the
   * adapter guarantees >= 3000ms between upstream calls per rental code.
   */
  cached: boolean;
  /** When the payload was fetched upstream (or served from cache). */
  fetchedAt: Date;
}

export interface RentalRefundResult {
  provider: OtpProviderName;
  rentalCode: string;
  /** True when upstream confirmed the refund (success === 1). */
  refunded: boolean;
  message?: string;
}

export interface RentalExtendResult {
  provider: OtpProviderName;
  rentalCode: string;
  /** New expiry after the extension (unix timestamp from the API). */
  expiresAt: Date;
  message?: string;
}

export interface RentalResetResult {
  provider: OtpProviderName;
  rentalCode: string;
  /** Upstream note: after a port reset, wait up to 3 minutes for messages. */
  message?: string;
}

/**
 * RentProvider — long-term number rental interface (docs/05 §"Long-Term
 * Number Rentals"). SMSPool is the primary rental provider (OTP-C); HeroSMS
 * `getRentNumber` ("Full rent") is an optional backup. Tiger SMS (OTP-B) has
 * no rental API and is excluded from rental routing.
 */
export interface RentProvider {
  readonly name: OtpProviderName;
  readonly mode: ProviderMode;

  /** POST /rental/retrieve_all — catalog with per-product refund metadata. */
  getRentalCatalog(type: RentalType): Promise<RentalCatalogRow[]>;
  /** POST /rental/retrieve_services — services for a product (or all). */
  getRentalServices(rentalId?: string | number): Promise<RentalServiceRow[]>;
  /** POST /rental/retrieve_pricing — `pricing` and `extend` maps. */
  getRentalPricing(rentalId?: string | number): Promise<RentalPricingMaps>;
  /**
   * POST /rental/service_price — HTTP-200 success:0 errors are surfaced as
   * typed ProviderErrors (post() checks BOTH !res.ok AND success === 0).
   */
  getRentalServicePrice(
    id: string | number,
    serviceId?: string | number,
    days?: number,
  ): Promise<RentalServicePriceResult>;
  /** POST /rental/stock — availability count for a product/duration. */
  getRentalStock(
    id: string | number,
    days: number,
    serviceId?: string | number,
  ): Promise<RentalStockResult>;
  /** POST /purchase/rental — mandatory Idempotency-Key (order UUID). */
  purchaseRental(params: PurchaseRentalParams): Promise<RentalPurchaseResult>;
  /** POST /rental/retrieve — active rentals. */
  getActiveRentals(): Promise<ActiveRentalRow[]>;
  /** POST /rental/retrieve_history — all non-refunded rentals incl. expired. */
  getRentalHistory(): Promise<ActiveRentalRow[]>;
  /** POST /rental/history — action audit log. */
  getRentalAuditLog(): Promise<RentalAuditEntry[]>;
  /** POST /rental/info — single rental. */
  getRentalInfo(rentalCode: string): Promise<RentalInfoRow>;
  /**
   * POST /rental/retrieve_messages — throttled to one upstream call per
   * 3000ms per rental code (provider caches 3s per rental).
   */
  getRentalMessages(rentalCode: string): Promise<RentalMessagesResult>;
  /** POST /rental/refund — user_canceled refund path. */
  refundRental(rentalCode: string): Promise<RentalRefundResult>;
  /** POST /rental/extend — prepaid, explicit user action only (type=1 products). */
  extendRental(rentalCode: string, days: number): Promise<RentalExtendResult>;
  /** POST /rental/reset — carrier port reset; 400 for non-resettable types. */
  resetRentalPort(rentalCode: string): Promise<RentalResetResult>;
}

// ---------------------------------------------------------------------------
// Refund eligibility (PURE — no HTTP; heavily unit-tested)
// ---------------------------------------------------------------------------

export type RefundIneligibleReason =
  | "not_refundable"
  | "below_refund_min_days"
  | "refund_window_expired"
  | "sms_already_received";

/**
 * Guaranteed refund reason_code stored on the ledger for an eligible
 * user_canceled refund (docs/05 §Guaranteed Auto-Refund reason_codes).
 */
export const REFUND_ELIGIBLE_REASON = "user_canceled";

export interface RefundEligibilityInput extends RentalRefundMetadata {
  /** Duration purchased (days). */
  days: number;
  /** Purchase time. */
  purchasedAt: Date | number;
  /** SMS received on this rental so far (0 = none). */
  smsReceivedCount: number;
  /** Current time (injectable for deterministic tests). */
  now: Date | number;
}

export interface RefundEligibilityResult {
  eligible: boolean;
  /**
   * When eligible → "user_canceled" (the ledger reason_code). When not →
   * one of RefundIneligibleReason (checked in spec order).
   */
  reason: typeof REFUND_ELIGIBLE_REASON | RefundIneligibleReason;
}

const MS_PER_HOUR = 3_600_000;

function toMs(value: Date | number): number {
  return value instanceof Date ? value.getTime() : value;
}

/**
 * Spec matrix (docs/05 §Ledger & Billing Rules for Rentals, user_canceled
 * path — provisioning-failure refunds are handled elsewhere):
 *
 * eligible ONLY IF isRefundable === 1 AND days >= refundMinDays AND within
 * refundWithinHours of purchase AND smsReceivedCount === 0.
 *
 * Integer math only (hours/days as integers; elapsed time in integer ms).
 * Boundaries are inclusive: days === refundMinDays and elapsed === window
 * are eligible. refundMinDays === 0 means "no floor" (is_refundable === 0
 * already covers "never"). ASSUMPTION: isRefundable === 1 with
 * refundWithinHours === 0 is a malformed/never-window product → treated as
 * refund_window_expired (a 0-hour window is never usable). Negative elapsed
 * (clock skew) is clamped to 0 rather than failing the refund.
 */
export function refundEligibility(
  input: RefundEligibilityInput,
): RefundEligibilityResult {
  const { isRefundable, refundWithinHours, refundMinDays, days, smsReceivedCount } = input;

  if (isRefundable !== 1) {
    return { eligible: false, reason: "not_refundable" };
  }
  if (refundMinDays > 0 && days < refundMinDays) {
    return { eligible: false, reason: "below_refund_min_days" };
  }

  const purchasedAtMs = toMs(input.purchasedAt);
  const nowMs = toMs(input.now);
  // Clamp clock skew; integer-ms math (never floats).
  const elapsedMs = Math.max(0, nowMs - purchasedAtMs);
  if (refundWithinHours <= 0 || elapsedMs > refundWithinHours * MS_PER_HOUR) {
    return { eligible: false, reason: "refund_window_expired" };
  }

  if (smsReceivedCount !== 0) {
    return { eligible: false, reason: "sms_already_received" };
  }

  return { eligible: true, reason: REFUND_ELIGIBLE_REASON };
}

/**
 * Compute the integer USD cents cost for a rental duration from the catalog
 * pricing map (duration → USD string). Pure — no HTTP. The live
 * /purchase/rental response may omit cost fields, so the DB layer can use
 * this alongside the persisted catalog row for hold → capture.
 */
export function rentalCostMinor(
  pricingUsd: Record<string, string>,
  days: number,
): number {
  const usd = pricingUsd[String(days)];
  if (usd === undefined) {
    throw new ProviderError(
      "PRICE_NOT_FOUND",
      `SMSPool rental: no price for ${String(days)}-day duration`,
      422,
      "smspool",
    );
  }
  return parseUsdStringToCents(usd);
}

// ---------------------------------------------------------------------------
// Zod schemas — validate every response shape; never assume 200 = success
// ---------------------------------------------------------------------------

/** Lenient 0/1 flag — SMSPool returns is_refundable/refund as 0/1 (sometimes "0"/"1"/bool). */
const zeroOneFlagSchema = z
  .union([z.literal(0), z.literal(1), z.literal("0"), z.literal("1"), z.boolean()])
  .transform((v) => (v === 1 || v === "1" || v === true ? 1 : 0));

/** Identifier fields arrive as string or number across SMSPool endpoints. */
const idSchema = z.union([z.string(), z.number()]);

/** POST /rental/retrieve_all → { data: [...] }. */
export const smspoolRentalCatalogItemSchema = z.object({
  ID: idSchema,
  name: z.string(),
  region: z.string().optional(),
  tag: z.string().optional(),
  pool: z.number().optional(),
  priority: z.number().optional(),
  /** Duration → USD price string map ({"1": "1.50", "7": "7.00", ...}). */
  pricing: z.record(z.string(), z.string()),
  // Refund metadata is MANDATORY per spec — required, never assumed.
  is_refundable: zeroOneFlagSchema,
  refund_within: z.number().int(),
  refund_min_days: z.number().int(),
  /** JSON string when single-service, null otherwise. */
  single_service: z.union([z.string(), z.null()]).optional(),
  /** JSON string when single-service extendable, null otherwise. */
  single_service_extend: z.union([z.string(), z.null()]).optional(),
});

export const smspoolRentalCatalogResponseSchema = z.object({
  data: z.array(smspoolRentalCatalogItemSchema),
});

/** POST /rental/retrieve_services → array of { ID, name, pool }. */
export const smspoolRentalServiceSchema = z.object({
  ID: idSchema,
  name: z.string(),
  pool: z.number(),
});

/** Lenient variant for parsing single_service / single_service_extend JSON strings. */
const singleServiceJsonSchema = z.object({
  ID: idSchema.optional(),
  id: idSchema.optional(),
  name: z.string().optional(),
  pool: z.number().optional(),
});

/** POST /rental/retrieve_pricing → { pricing, extend } maps. */
export const smspoolRentalPricingResponseSchema = z.object({
  pricing: z.record(z.string(), z.string()),
  extend: z.record(z.string(), z.string()),
});

/** POST /rental/service_price → { success: 1, price } (success:0 handled in post()). */
export const smspoolRentalServicePriceResponseSchema = z.object({
  success: z.number(),
  price: z.string(),
  days: z.number().optional(),
  message: z.string().optional(),
  type: z.string().optional(),
});

/** POST /rental/stock → { count }. */
export const smspoolRentalStockResponseSchema = z.object({
  count: z.number().int(),
});

/**
 * POST /purchase/rental → { days, expiry, message, phonenumber, rental_code }.
 * ASSUMPTION: cost/cost_in_cents are an optional superset (mock + newer API);
 * the live response may omit them — callers fall back to rentalCostMinor().
 */
export const smspoolRentalPurchaseResponseSchema = z.object({
  days: z.number().int(),
  /** Unix timestamp (seconds). */
  expiry: z.number(),
  message: z.string().optional(),
  phonenumber: idSchema,
  rental_code: idSchema,
  cost: z.string().optional(),
  cost_in_cents: z.number().int().optional(),
});

/** POST /rental/retrieve + /rental/retrieve_history rows. */
export const smspoolRentalActiveSchema = z.object({
  country_name: z.string(),
  /** Unix timestamp (seconds). */
  expiration_date: z.number(),
  phonenumber: idSchema,
  rental: idSchema,
  rental_code: idSchema,
  source: z.number(),
  state: z.string(),
  type: z.number(),
});

/** POST /rental/history audit entries. */
export const smspoolRentalHistoryEntrySchema = z.object({
  ID: idSchema,
  action: z.string(),
  cost: z.string(),
  rental: idSchema,
  timestamp: z.string(),
});

/** POST /rental/info → single rental. */
export const smspoolRentalInfoSchema = z.object({
  auto_extend: zeroOneFlagSchema,
  country_name: z.string(),
  /** Unix timestamp (seconds). */
  expiration_date: z.number(),
  phonenumber: idSchema,
  price: z.string(),
  refund: zeroOneFlagSchema,
  rental: idSchema,
  rental_code: idSchema,
  service: idSchema,
  service_name: z.string(),
  source: z.number(),
  type: z.number(),
});

/** POST /rental/retrieve_messages → { messages, source }. */
export const smspoolRentalMessagesResponseSchema = z.object({
  messages: z.array(
    z.object({
      ID: idSchema,
      message: z.string(),
      sender: idSchema,
      timestamp: z.string(),
    }),
  ),
  source: z.number(),
});

/** POST /rental/refund + /rental/reset action responses. */
export const smspoolRentalActionResponseSchema = z.object({
  success: z.number(),
  message: z.string().optional(),
  type: z.string().optional(),
  refund: zeroOneFlagSchema.optional(),
});

/** POST /rental/extend → { expiration_date, message }. */
export const smspoolRentalExtendResponseSchema = z.object({
  /** Unix timestamp (seconds). */
  expiration_date: z.number(),
  message: z.string().optional(),
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toMinorMap(
  usd: Record<string, string> | undefined,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(usd ?? {})) {
    out[key] = parseUsdStringToCents(value);
  }
  return out;
}

function safeCostMinor(usd: string): number | undefined {
  try {
    return parseUsdStringToCents(usd);
  } catch {
    return undefined;
  }
}

/**
 * Vendor datetimes are "YYYY-MM-DD HH:mm:ss" (ASSUMPTION: UTC — SMSPool does
 * not ship timezone offsets) or ISO 8601. Normalize to ISO so parsing is
 * consistent across runtimes; unparseable values fall back to epoch.
 */
function parseVendorTimestamp(value: string): Date {
  const iso = value.includes("T")
    ? value
    : `${value.replace(" ", "T")}Z`;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? new Date(0) : parsed;
}

/**
 * Parse single_service / single_service_extend: a JSON string for
 * single-service products, null otherwise. Malformed JSON or an unexpected
 * shape degrades to null (the product is then treated as multi-service).
 */
function parseSingleService(
  raw: string | null | undefined,
): RentalServiceRow | null {
  if (raw === null || raw === undefined || raw === "") return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const item = singleServiceJsonSchema.safeParse(parsed);
    if (item.success) {
      const id = item.data.ID ?? item.data.id;
      return {
        id: id === undefined ? "" : String(id),
        name: item.data.name ?? "",
        pool: item.data.pool ?? 0,
      };
    }
  } catch {
    // Not valid JSON — treat as "no single-service constraint".
  }
  return null;
}

function mapActiveRentals(data: unknown, path: string): ActiveRentalRow[] {
  const parsed = z.array(smspoolRentalActiveSchema).safeParse(data);
  if (!parsed.success) {
    throw new ProviderError("unknown", `SMSPool ${path}: unexpected shape`, undefined, "smspool");
  }
  return parsed.data.map((row) => ({
    rentalCode: String(row.rental_code),
    phoneNumber: String(row.phonenumber),
    rentalId: String(row.rental),
    countryName: row.country_name,
    state: row.state,
    type: row.type,
    source: row.source,
    expiresAt: new Date(row.expiration_date * 1000),
  }));
}

// ---------------------------------------------------------------------------
// SmspoolRentalProvider
// ---------------------------------------------------------------------------

/**
 * SMSPool (OTP-C) — long-term number rentals via the native REST API.
 * Mirrors SmsPoolProvider patterns: form-encoded POST + Bearer auth, typed
 * errors (switch on `type`, never message text), Zod validation on every
 * response, and the both-checks rule (!res.ok AND data.success === 0).
 */
export class SmspoolRentalProvider implements RentProvider {
  readonly name = "smspool" as const;
  readonly mode = getProviderMode("smspool");

  /** Client-side 3s message cache keyed by rental code (provider caches 3s upstream). */
  private readonly messageCache = new Map<
    string,
    { at: number; data: RentalMessagesResult }
  >();

  private get baseUrl(): string {
    return this.mode === "mock" ? smspoolMockUrl() : SMSPOOL_LIVE_URL;
  }

  private get apiKey(): string {
    const key = process.env.SMSPOOL_API_KEY ?? "";
    if (!key && this.mode !== "mock") {
      throw new ProviderError("INVALID_KEY", "SMSPOOL_API_KEY is not set", 401, "smspool");
    }
    return key || "mock_key";
  }

  /**
   * POST to SMSPool with form-encoded body + Bearer auth.
   * Checks BOTH !res.ok AND data.success === 0 (mixed HTTP 200 failures —
   * /rental/service_price is a documented offender).
   */
  private async post<T>(
    path: string,
    body: Record<string, string | number>,
    headers: Record<string, string> = {},
  ): Promise<T> {
    const form = new URLSearchParams(
      Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v)])),
    );
    const response = await fetchWithTimeout(
      `${this.baseUrl}${path}`,
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "Content-Type": "application/x-www-form-urlencoded",
          ...headers,
        },
        body: form.toString(),
      },
      OTP_TIMEOUT_MS,
    );

    const text = await response.text();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      // Non-JSON response (gateway error)
      if (response.status >= 500) {
        throw new ProviderError("server_error", `SMSPool ${path} returned ${response.status}`, response.status, "smspool");
      }
      throw new ProviderError("unknown", `SMSPool ${path}: non-JSON response: ${text.slice(0, 200)}`, response.status, "smspool");
    }

    if (response.status >= 500) {
      throw new ProviderError("server_error", `SMSPool ${path} returned ${response.status}`, response.status, "smspool");
    }

    // Never trust res.ok alone — check success === 0 when present
    const obj = data as Record<string, unknown>;
    if (obj && typeof obj === "object" && "success" in obj && obj.success === 0) {
      this.throwTypedError(path, obj, response.status);
    }

    if (!response.ok) {
      this.throwTypedError(path, obj, response.status);
    }

    return data as T;
  }

  /** Switch on typed `type`, never on `message` text. */
  private throwTypedError(path: string, obj: Record<string, unknown>, httpStatus: number): never {
    const type = typeof obj.type === "string" ? obj.type : undefined;
    const message = typeof obj.message === "string" ? obj.message : "SMSPool error";

    const knownTypes = [
      "MISSING_PARAMETER", "INVALID_PARAMETER", "INVALID_POOL", "INVALID_KEY",
      "API_KEY_SCOPE", "RATE_LIMITED", "IDEMPOTENCY_IN_PROGRESS",
      "OUT_OF_STOCK", "PRICE_NOT_FOUND", "BALANCE_ERROR",
    ] as const;

    if (type && (knownTypes as readonly string[]).includes(type)) {
      throw new ProviderError(type as any, `SMSPool ${path}: ${message}`, httpStatus, "smspool");
    }

    // Older errors may omit type — infer from message keywords as fallback
    const msg = message.toLowerCase();
    if (msg.includes("out of stock")) throw new ProviderError("OUT_OF_STOCK", message, httpStatus, "smspool");
    if (msg.includes("price")) throw new ProviderError("PRICE_NOT_FOUND", message, httpStatus, "smspool");
    if (msg.includes("balance")) throw new ProviderError("BALANCE_ERROR", message, httpStatus, "smspool");
    if (msg.includes("key")) throw new ProviderError("INVALID_KEY", message, httpStatus, "smspool");
    if (httpStatus === 429) throw new ProviderError("RATE_LIMITED", message, httpStatus, "smspool");

    throw new ProviderError("unknown", `SMSPool ${path}: ${message}`, httpStatus, "smspool");
  }

  // -------------------------------------------------------------------------
  // Catalog & pricing
  // -------------------------------------------------------------------------

  async getRentalCatalog(type: RentalType): Promise<RentalCatalogRow[]> {
    // Runtime guard: JS callers (or `as any`) could pass anything.
    const t = type as number;
    if (t !== 0 && t !== 1) {
      throw new ProviderError("INVALID_PARAMETER", `rental type must be 0 or 1, got ${String(type)}`, undefined, "smspool");
    }

    const data = await this.post<unknown>("/rental/retrieve_all", { type });
    const parsed = smspoolRentalCatalogResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new ProviderError("unknown", "SMSPool /rental/retrieve_all: unexpected shape", undefined, "smspool");
    }

    return parsed.data.data.map((item) => {
      const pricingUsd = item.pricing;
      return {
        id: String(item.ID),
        name: item.name,
        region: item.region ?? "",
        tag: item.tag ?? "",
        pool: item.pool ?? 0,
        priority: item.priority ?? 0,
        pricingUsd,
        pricingMinor: toMinorMap(pricingUsd),
        isRefundable: item.is_refundable,
        refundWithinHours: item.refund_within,
        refundMinDays: item.refund_min_days,
        singleService: parseSingleService(item.single_service),
        singleServiceExtend: parseSingleService(item.single_service_extend),
        type,
      } satisfies RentalCatalogRow;
    });
  }

  async getRentalServices(rentalId?: string | number): Promise<RentalServiceRow[]> {
    const body: Record<string, string | number> = {};
    if (rentalId !== undefined) body.rental = rentalId;
    const data = await this.post<unknown>("/rental/retrieve_services", body);
    const parsed = z.array(smspoolRentalServiceSchema).safeParse(data);
    if (!parsed.success) {
      throw new ProviderError("unknown", "SMSPool /rental/retrieve_services: unexpected shape", undefined, "smspool");
    }
    return parsed.data.map((s) => ({ id: String(s.ID), name: s.name, pool: s.pool }));
  }

  async getRentalPricing(rentalId?: string | number): Promise<RentalPricingMaps> {
    const body: Record<string, string | number> = {};
    if (rentalId !== undefined) body.id = rentalId;
    const data = await this.post<unknown>("/rental/retrieve_pricing", body);
    const parsed = smspoolRentalPricingResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new ProviderError("unknown", "SMSPool /rental/retrieve_pricing: unexpected shape", undefined, "smspool");
    }
    return {
      pricingUsd: parsed.data.pricing,
      pricingMinor: toMinorMap(parsed.data.pricing),
      extendUsd: parsed.data.extend,
      extendMinor: toMinorMap(parsed.data.extend),
    };
  }

  /**
   * POST /rental/service_price — quirk endpoint: returns HTTP 200 with
   * { success: 0 } errors (post() surfaces them as typed ProviderErrors).
   * ASSUMPTION (undocumented param shape): `id` (product) + optional
   * `service_id` + optional `days` (default 1); success → { success: 1, price }.
   */
  async getRentalServicePrice(
    id: string | number,
    serviceId?: string | number,
    days = 1,
  ): Promise<RentalServicePriceResult> {
    const body: Record<string, string | number> = { id, days };
    if (serviceId !== undefined) body.service_id = serviceId;

    const data = await this.post<unknown>("/rental/service_price", body);
    const parsed = smspoolRentalServicePriceResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new ProviderError("unknown", "SMSPool /rental/service_price: unexpected shape", undefined, "smspool");
    }
    return {
      provider: "smspool",
      id: String(id),
      ...(serviceId !== undefined ? { serviceId: String(serviceId) } : {}),
      days,
      priceUsd: parsed.data.price,
      priceMinor: parseUsdStringToCents(parsed.data.price),
    };
  }

  async getRentalStock(
    id: string | number,
    days: number,
    serviceId?: string | number,
  ): Promise<RentalStockResult> {
    if (!Number.isInteger(days) || days <= 0) {
      throw new ProviderError("INVALID_PARAMETER", `rental days must be a positive integer, got ${String(days)}`, undefined, "smspool");
    }
    const body: Record<string, string | number> = { id, days };
    if (serviceId !== undefined) body.service_id = serviceId;

    const data = await this.post<unknown>("/rental/stock", body);
    const parsed = smspoolRentalStockResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new ProviderError("unknown", "SMSPool /rental/stock: unexpected shape", undefined, "smspool");
    }
    return { provider: "smspool", count: parsed.data.count };
  }

  // -------------------------------------------------------------------------
  // Purchasing
  // -------------------------------------------------------------------------

  async purchaseRental(params: PurchaseRentalParams): Promise<RentalPurchaseResult> {
    // Mandatory Idempotency-Key header — pass the caller's order UUID through.
    if (!params.idempotencyKey || params.idempotencyKey.trim() === "") {
      throw new ProviderError(
        "MISSING_PARAMETER",
        "purchaseRental requires idempotencyKey (order UUID) for the Idempotency-Key header",
        undefined,
        "smspool",
      );
    }
    if (!Number.isInteger(params.days) || params.days <= 0) {
      throw new ProviderError("INVALID_PARAMETER", `rental days must be a positive integer, got ${String(params.days)}`, undefined, "smspool");
    }

    const body: Record<string, string | number> = {
      id: params.id,
      days: params.days,
      create_token: params.createToken ? 1 : 0,
    };
    if (params.serviceId !== undefined) body.service_id = params.serviceId;
    if (params.city !== undefined) body.city = params.city;
    if (params.state !== undefined) body.state = params.state;
    if (params.zipcode !== undefined) body.zipcode = params.zipcode;

    const data = await this.post<unknown>(
      "/purchase/rental",
      body,
      { "Idempotency-Key": params.idempotencyKey },
    );

    const parsed = smspoolRentalPurchaseResponseSchema.safeParse(data);
    if (!parsed.success) {
      // success:0 already handled in post(); this is a shape mismatch
      throw new ProviderError("unknown", "SMSPool /purchase/rental: unexpected shape", undefined, "smspool");
    }

    const order = parsed.data;
    // Integer cents only: prefer cost_in_cents; fall back to the USD string.
    let costMinor: number | undefined;
    if (order.cost_in_cents !== undefined) {
      costMinor = order.cost_in_cents;
    } else if (order.cost !== undefined) {
      costMinor = safeCostMinor(order.cost);
    }

    return {
      provider: "smspool",
      rentalCode: String(order.rental_code),
      phoneNumber: String(order.phonenumber),
      days: order.days,
      expiresAt: new Date(order.expiry * 1000),
      ...(costMinor !== undefined ? { costMinor } : {}),
      ...(order.message ? { message: order.message } : {}),
    };
  }

  // -------------------------------------------------------------------------
  // Active state, history & caching
  // -------------------------------------------------------------------------

  async getActiveRentals(): Promise<ActiveRentalRow[]> {
    const data = await this.post<unknown>("/rental/retrieve", {});
    return mapActiveRentals(data, "/rental/retrieve");
  }

  /** All non-refunded rentals, including expired ones. */
  async getRentalHistory(): Promise<ActiveRentalRow[]> {
    const data = await this.post<unknown>("/rental/retrieve_history", {});
    return mapActiveRentals(data, "/rental/retrieve_history");
  }

  /** Action audit log (purchase/extend/refund/reset/...). */
  async getRentalAuditLog(): Promise<RentalAuditEntry[]> {
    const data = await this.post<unknown>("/rental/history", {});
    const parsed = z.array(smspoolRentalHistoryEntrySchema).safeParse(data);
    if (!parsed.success) {
      throw new ProviderError("unknown", "SMSPool /rental/history: unexpected shape", undefined, "smspool");
    }
    return parsed.data.map((entry) => ({
      id: String(entry.ID),
      action: entry.action,
      costUsd: entry.cost,
      costMinor: safeCostMinor(entry.cost),
      rentalCode: String(entry.rental),
      timestamp: entry.timestamp,
      occurredAt: parseVendorTimestamp(entry.timestamp),
    }));
  }

  async getRentalInfo(rentalCode: string): Promise<RentalInfoRow> {
    const data = await this.post<unknown>("/rental/info", { rental_code: rentalCode });
    const parsed = smspoolRentalInfoSchema.safeParse(data);
    if (!parsed.success) {
      throw new ProviderError("unknown", "SMSPool /rental/info: unexpected shape", undefined, "smspool");
    }
    const info = parsed.data;
    return {
      rentalCode: String(info.rental_code),
      phoneNumber: String(info.phonenumber),
      rentalId: String(info.rental),
      countryName: info.country_name,
      serviceId: String(info.service),
      serviceName: info.service_name,
      type: info.type,
      source: info.source,
      autoExtend: info.auto_extend === 1,
      refundable: info.refund === 1,
      priceUsd: info.price,
      priceMinor: safeCostMinor(info.price),
      expiresAt: new Date(info.expiration_date * 1000),
    };
  }

  /**
   * POST /rental/retrieve_messages — the provider caches responses for 3
   * seconds per rental. This method enforces a client-side minimum interval
   * (RENTAL_MESSAGES_MIN_INTERVAL_MS = 3000ms) per rental code: calls inside
   * the window are served from a client-side cache (cached: true) WITHOUT an
   * upstream request, so callers can never violate the provider cache.
   * The interval is measured from the upstream request start (when the
   * provider's own cache entry begins).
   */
  async getRentalMessages(rentalCode: string): Promise<RentalMessagesResult> {
    const now = Date.now();
    const cached = this.messageCache.get(rentalCode);
    if (cached && now - cached.at < RENTAL_MESSAGES_MIN_INTERVAL_MS) {
      return { ...cached.data, cached: true, fetchedAt: new Date(cached.at) };
    }

    // Mark the request start BEFORE fetching (upstream cache starts at request time).
    const requestedAt = Date.now();
    const data = await this.post<unknown>("/rental/retrieve_messages", { rental_code: rentalCode });
    const parsed = smspoolRentalMessagesResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new ProviderError("unknown", "SMSPool /rental/retrieve_messages: unexpected shape", undefined, "smspool");
    }

    const result: RentalMessagesResult = {
      provider: "smspool",
      rentalCode,
      messages: parsed.data.messages.map((m) => ({
        id: String(m.ID),
        message: m.message,
        sender: String(m.sender),
        timestamp: m.timestamp,
        receivedAt: parseVendorTimestamp(m.timestamp),
      })),
      cached: false,
      fetchedAt: new Date(requestedAt),
    };

    this.pruneMessageCache();
    this.messageCache.set(rentalCode, { at: requestedAt, data: result });
    return result;
  }

  /** Bound memory: keep at most 1000 rental codes, evicting oldest first. */
  private pruneMessageCache(): void {
    if (this.messageCache.size < 1000) return;
    const byAge = [...this.messageCache.entries()].sort((a, b) => a[1].at - b[1].at);
    const excess = this.messageCache.size - 999;
    for (const [key] of byAge.slice(0, excess)) {
      this.messageCache.delete(key);
    }
  }

  // -------------------------------------------------------------------------
  // Refund / extend / reset
  // -------------------------------------------------------------------------

  /**
   * POST /rental/refund — user_canceled refund path. Upstream rejects
   * non-refundable products and rentals that received SMS (HTTP 200
   * success:0 or 4xx) — surfaced as typed ProviderErrors by post().
   * Gate calls through refundEligibility() first for the full spec matrix.
   */
  async refundRental(rentalCode: string): Promise<RentalRefundResult> {
    const data = await this.post<unknown>("/rental/refund", { rental_code: rentalCode });
    const parsed = smspoolRentalActionResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new ProviderError("unknown", "SMSPool /rental/refund: unexpected shape", undefined, "smspool");
    }
    // success: 1 = refunded (post() already threw on success: 0)
    return {
      provider: "smspool",
      rentalCode,
      refunded: parsed.data.success === 1,
      ...(parsed.data.message ? { message: parsed.data.message } : {}),
    };
  }

  /**
   * POST /rental/extend — prepaid, explicit user action only. Show the
   * Extend button only when the product type === 1 and extend pricing
   * exists. Never call /rental/auto_extend (keeps numbers from renewing
   * silently without a fresh balance check).
   */
  async extendRental(rentalCode: string, days: number): Promise<RentalExtendResult> {
    if (!Number.isInteger(days) || days <= 0) {
      throw new ProviderError("INVALID_PARAMETER", `rental days must be a positive integer, got ${String(days)}`, undefined, "smspool");
    }
    const data = await this.post<unknown>("/rental/extend", { rental_code: rentalCode, days });
    const parsed = smspoolRentalExtendResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new ProviderError("unknown", "SMSPool /rental/extend: unexpected shape", undefined, "smspool");
    }
    return {
      provider: "smspool",
      rentalCode,
      expiresAt: new Date(parsed.data.expiration_date * 1000),
      ...(parsed.data.message ? { message: parsed.data.message } : {}),
    };
  }

  /**
   * POST /rental/reset — resets the carrier port (wait up to 3 minutes for
   * incoming messages). Returns 400 for rental types that don't support
   * resets — surfaced as a typed ProviderError (post() throws on !res.ok).
   * Optional Overwatch support tool.
   */
  async resetRentalPort(rentalCode: string): Promise<RentalResetResult> {
    const data = await this.post<unknown>("/rental/reset", { rental_code: rentalCode });
    const parsed = smspoolRentalActionResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new ProviderError("unknown", "SMSPool /rental/reset: unexpected shape", undefined, "smspool");
    }
    return {
      provider: "smspool",
      rentalCode,
      ...(parsed.data.message ? { message: parsed.data.message } : {}),
    };
  }
}