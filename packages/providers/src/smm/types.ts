import { z } from "zod";

/**
 * SMM provider types, mixed-type Zod schemas, and micro-USD money math.
 *
 * Both panels (JAP / MoreThanPanel) speak the same v2 protocol:
 * single POST /api/v2 (application/x-www-form-urlencoded) sending `key` and
 * `action` in the body; JSON responses. No header auth, OAuth, webhooks,
 * Idempotency-Key, or sandbox mode.
 *
 * Customer-facing labels: Option A — Standard (JAP / SMM-A),
 * Option B — Backup (MoreThanPanel / SMM-B). Provider names NEVER shown.
 */

export const SMM_TIMEOUT_MS = 10_000;

export type SmmProviderName = "jap" | "morethanpanel";

/** Internal waterfall order: SMM-A (JAP) → SMM-B (MoreThanPanel). */
export const SMM_WATERFALL: SmmProviderName[] = ["jap", "morethanpanel"];

export type SmmProviderMode = "mock" | "live_test" | "live";

export function getSmmProviderMode(name: SmmProviderName): SmmProviderMode {
  const envKey =
    name === "jap" ? "PROVIDER_MODE_JAP" : "PROVIDER_MODE_MORETHANPANEL";
  const mode = process.env[envKey];
  if (mode === "mock" || mode === "live_test" || mode === "live") return mode;
  return "mock";
}

// ---------------------------------------------------------------------------
// Micro-USD money math (Pure BigInt — zero floats)
// ---------------------------------------------------------------------------

/** $1 = 1_000_000n micro-USD. 1 kobo = 10n ** 10n. */
export const MICRO_USD_SCALE = 1_000_000n;
export const KOBO_SCALE = 10_000_000_000n;

export const divCeil = (a: bigint, b: bigint): bigint => (a + b - 1n) / b;
export const divFloor = (a: bigint, b: bigint): bigint => a / b;

/**
 * order_cost_micro_usd = ceil((rate_micro_usd * quantity) / 1000)
 * Rate is quoted per 1,000 units. Pure BigInt — NEVER Math.ceil on BigInt.
 */
export function orderCostMicroUsd(
  rateMicroUsd: bigint,
  quantity: bigint,
): bigint {
  return divCeil(rateMicroUsd * quantity, 1000n);
}

/**
 * landed_cost_kobo = divCeil(cost_micro_usd * effective_fx_micro_ngn, 10_000_000_000n)
 */
export function landedCostKobo(
  costMicroUsd: bigint,
  effectiveFxMicroNgN: bigint,
): bigint {
  return divCeil(costMicroUsd * effectiveFxMicroNgN, KOBO_SCALE);
}

/**
 * Partial refund math (integer kobo only):
 * refund_kobo = (BigInt(remains) * BigInt(charged_kobo)) / BigInt(quantity)
 * floor integer division; verify 0 <= remains <= quantity.
 */
export function partialRefundKobo(
  remains: bigint,
  chargedKobo: bigint,
  quantity: bigint,
): bigint {
  if (remains < 0n || remains > quantity) {
    throw new Error(
      `partialRefundKobo: remains (${remains}) out of range [0, ${quantity}]`,
    );
  }
  return divFloor(remains * chargedKobo, quantity);
}

/**
 * 83% cost guard: landed_cost_kobo <= divFloor(charged_kobo * 83n, 100n)
 * Guarantees >= 17% gross margin pre-fee, >= 15.5% net after 1.5% Bachs fee.
 */
export function costGuardOk(
  landedCostKobo: bigint,
  chargedKobo: bigint,
): boolean {
  return landedCostKobo <= divFloor(chargedKobo * 83n, 100n);
}

/**
 * Parse a 5-decimal USD string ("100.84292", "0.27819") to micro-USD BigInt.
 * Never float. Asserts nothing about currency — caller asserts currency === "USD".
 */
export function parseUsdToMicroUsd(usd: string): bigint {
  const cleaned = usd.trim();
  const match = cleaned.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!match) {
    throw new Error(`Cannot parse USD string to micro-USD: ${usd}`);
  }
  const sign = match[1] === "-" ? -1n : 1n;
  const whole = BigInt(match[2]);
  const fracRaw = match[3] ?? "";
  // Pad/truncate fraction to 6 decimal places (micro-USD)
  const fracPadded = fracRaw.padEnd(6, "0").slice(0, 6);
  const frac = BigInt(fracPadded);
  return sign * (whole * MICRO_USD_SCALE + frac);
}

/** Convert micro-USD to a display string (for logs/debug only). */
export function microUsdToDisplay(micro: bigint): string {
  const negative = micro < 0n;
  const abs = negative ? -micro : micro;
  const whole = abs / MICRO_USD_SCALE;
  const frac = (abs % MICRO_USD_SCALE).toString().padStart(6, "0");
  return `${negative ? "-" : ""}$${whole}.${frac}`;
}

// ---------------------------------------------------------------------------
// Mixed-type Zod schemas (identical across JAP & MoreThanPanel)
// ---------------------------------------------------------------------------

/**
 * action=services: `service` is a NUMBER, while `rate`, `min`, `max` are
 * STRINGS; `refill` and `cancel` are booleans. No dripfeed/refill_days fields.
 */
export const smmServiceSchema = z.object({
  service: z.number(),
  rate: z.string(),
  min: z.string(),
  max: z.string(),
  refill: z.boolean(),
  cancel: z.boolean(),
  // Non-Default types exist but v1 restricts to "Default"
  type: z.string().optional(),
  category: z.string().optional(),
  name: z.string().optional(),
});

export const smmServicesResponseSchema = z.array(smmServiceSchema);

/**
 * action=add response: { order: <number> } or { error: "..." }.
 */
export const smmAddResponseSchema = z.union([
  z.object({ order: z.number() }),
  z.object({ error: z.string() }),
]);

/**
 * action=status (single order): start_count, remains, charge are STRINGS.
 * status is one of the 6-value lifecycle (American "Canceled", single l).
 */
export const SMM_STATUSES = [
  "Pending",
  "In progress",
  "Processing",
  "Completed",
  "Partial",
  "Canceled",
] as const;
export type SmOrderStatus = (typeof SMM_STATUSES)[number];

export const smmStatusSchema = z.object({
  order: z.union([z.number(), z.string()]).optional(),
  status: z.string(),
  start_count: z.string(),
  remains: z.string(),
  charge: z.string(),
});

/**
 * action=status with orders=ID1,ID2,... (up to 100) returns an OBJECT keyed by
 * string order ID (e.g., {"1": {...}, "10": {"error": "Incorrect order ID"}}),
 * NOT an array. Per-item inline { error } objects.
 */
export const smmBatchStatusItemSchema = z.union([
  z.object({
    status: z.string(),
    start_count: z.string(),
    remains: z.string(),
    charge: z.string(),
  }),
  z.object({ error: z.string() }),
]);

export const smmBatchStatusResponseSchema = z.record(
  z.string(),
  smmBatchStatusItemSchema,
);

/**
 * action=refill: single (order) returns { "refill": "1" } (STRING), whereas
 * multiple (orders) returns [{ "order": 1, "refill": 1 }] (NUMBER) or
 * { "order": 3, "refill": { "error": "..." } } (OBJECT). Explicit unions.
 */
export const smmRefillSingleSchema = z.object({
  refill: z.union([z.string(), z.number()]),
});

export const smmRefillBatchItemSchema = z.object({
  order: z.number(),
  refill: z.union([z.number(), z.object({ error: z.string() })]),
});

export const smmRefillBatchResponseSchema = z.array(smmRefillBatchItemSchema);

/**
 * action=cancel (plural orders= only, up to 100 IDs) returns arrays with
 * inline per-item { error }. cancel: 1 = request ACCEPTED, not refunded.
 */
export const smmCancelBatchItemSchema = z.union([
  z.object({ order: z.number(), cancel: z.number() }),
  z.object({ order: z.number(), error: z.string() }),
]);

/** action=balance: { balance: "100.84292", currency: "USD" } */
export const smmBalanceSchema = z.object({
  balance: z.string(),
  currency: z.string().optional(),
});

/** Generic v2 error envelope: { error: "..." } (often with HTTP 200). */
export const smmErrorResponseSchema = z.object({ error: z.string() });

// ---------------------------------------------------------------------------
// Provider error taxonomy
// ---------------------------------------------------------------------------

export class SmProviderError extends Error {
  constructor(
    public readonly type: SmErrorType,
    message: string,
    public readonly httpStatus?: number,
    public readonly provider?: SmmProviderName,
  ) {
    super(message);
    this.name = "SmProviderError";
  }
}

export type SmErrorType =
  | "invalid_api_key" // 401: Invalid API key
  | "incorrect_request" // 404 or 200: missing/unknown action or param
  | "incorrect_order_id" // 200: Incorrect order ID
  | "incorrect_service_id" // 200: Incorrect service ID (triggers cached refresh)
  | "quantity_too_low" // 200: Quantity less than minimal N
  | "quantity_too_high" // 200: Quantity more than maximum N
  | "not_enough_funds" // 200: Not enough funds on balance
  | "network_error"
  | "timeout"
  | "server_error"
  | "unknown";

/** Errors that allow pre-dispatch failover (SMM-A → SMM-B). */
export const SMM_FAILOVER_ERRORS: ReadonlySet<SmErrorType> = new Set([
  "incorrect_service_id",
  "not_enough_funds",
  "network_error",
  "timeout",
  "server_error",
]);

/** Circuit-breaker-eligible errors (3 consecutive → cooldown). */
export const SMM_BREAKER_ERRORS: ReadonlySet<SmErrorType> = new Set([
  "network_error",
  "timeout",
  "server_error",
]);

/**
 * Map a v2 { error: "..." } message (or HTTP status) to a typed error.
 * Validation returns ONE error at a time in order: service ID → quantity → balance.
 */
export function classifySmmError(
  message: string,
  httpStatus: number,
  provider: SmmProviderName,
): SmProviderError {
  const msg = message.toLowerCase();

  if (httpStatus === 401 || msg.includes("invalid api key")) {
    return new SmProviderError("invalid_api_key", message, httpStatus, provider);
  }
  if (httpStatus === 404 || msg === "incorrect request") {
    return new SmProviderError("incorrect_request", message, httpStatus, provider);
  }
  if (msg.includes("incorrect order id")) {
    return new SmProviderError("incorrect_order_id", message, httpStatus, provider);
  }
  if (msg.includes("incorrect service id")) {
    return new SmProviderError("incorrect_service_id", message, httpStatus, provider);
  }
  if (msg.includes("quantity less than minimal")) {
    return new SmProviderError("quantity_too_low", message, httpStatus, provider);
  }
  if (msg.includes("quantity more than maximum")) {
    return new SmProviderError("quantity_too_high", message, httpStatus, provider);
  }
  if (msg.includes("not enough funds")) {
    return new SmProviderError("not_enough_funds", message, httpStatus, provider);
  }
  if (httpStatus >= 500) {
    return new SmProviderError("server_error", message, httpStatus, provider);
  }
  return new SmProviderError("unknown", message, httpStatus, provider);
}

// ---------------------------------------------------------------------------
// Interfaces
// ---------------------------------------------------------------------------

export interface SmService {
  service: number;
  rate: string; // per 1,000 units
  min: string;
  max: string;
  refill: boolean;
  cancel: boolean;
  type?: string;
}

export interface SmAddParams {
  service: number;
  quantity: number;
  link: string;
  /** v1: drip-feed DISABLED (runs/interval). quantity is per-run size. */
}

export interface SmAddResult {
  provider: SmmProviderName;
  orderId: number;
}

export interface SmStatusResult {
  provider: SmmProviderName;
  orderId: number;
  status: SmOrderStatus;
  startCount: string;
  remains: string;
  charge: string;
}

export interface SmCancelResult {
  provider: SmmProviderName;
  orderId: number;
  /** cancel: 1 = request ACCEPTED, not refunded. Poll until Canceled/Partial. */
  accepted: boolean;
  error?: string;
}

export interface SmRefillResult {
  provider: SmmProviderName;
  orderId: number;
  success: boolean;
  error?: string;
}

export interface SmBalanceResult {
  provider: SmmProviderName;
  currency: "USD";
  balanceMicroUsd: bigint;
  fetchedAt: Date;
}

export interface SmmProvider {
  readonly name: SmmProviderName;
  readonly mode: SmmProviderMode;

  getServices(): Promise<SmService[]>;
  add(params: SmAddParams): Promise<SmAddResult>;
  getStatus(orderId: number): Promise<SmStatusResult>;
  /** Batch status: up to 100 IDs, returns object keyed by string order ID. */
  getBatchStatus(orderIds: number[]): Promise<Record<string, SmStatusResult | { error: string }>>;
  cancel(orderIds: number[]): Promise<SmCancelResult[]>;
  refill(orderIds: number[]): Promise<SmRefillResult[]>;
  getBalance(): Promise<SmBalanceResult>;
}
