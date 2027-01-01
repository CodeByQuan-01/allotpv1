/**
 * Typed browser client for the six Overwatch admin endpoints
 * (GET/POST/PATCH /api/overwatch/*) plus BigInt-safe money formatting.
 *
 * Money rules (docs §Money): all kobo / USD-cent / micro amounts cross the
 * wire as JSON strings (bigint-safe). NEVER convert to float for money —
 * format from the raw string with BigInt math and render with
 * `tabular-nums font-mono`.
 */

// ---------------------------------------------------------------------------
// Response types
// ---------------------------------------------------------------------------

export interface KpiData {
  users: { total: number };
  otpOrders: {
    total: number;
    pending: number;
    received: number;
    needsReconcile: number;
  };
  smmOrders: { total: number; active: number; needsReconcile: number };
  deposits: { total: number; succeeded: number; volumeKobo: string };
  failoverEvents: { count: number };
}

export interface SolvencyData {
  userLiability: {
    totalKobo: string;
    availableKobo: string;
    heldKobo: string;
  };
  upstreamProviderFloat: {
    totalUsdCents: number;
    byProvider: { provider: string; usdCents: number; fetchedAt: string }[];
  };
  realizedWithdrawableNetProfit: {
    capturedOrdersKobo: string;
    landedCostKobo: string;
    refundsKobo: string;
    payoutAndInfraCostsKobo: string;
    netKobo: string;
  };
  withdrawalInvariant: { doNotWithdrawBelowKobo: string };
}

export interface RefundRow {
  orderId: string;
  type: "otp" | "smm";
  userId: string;
  status: string;
  provider: string | null;
  reasonCode: string | null;
  chargedKobo: string;
  refundedKobo: string;
  landedCostKobo: string;
  createdAt: string;
}

export interface RefundsData {
  count: number;
  rows: RefundRow[];
}

export interface PricingTier {
  id: string;
  category: string;
  tier: string;
  flatFeeKobo: string;
  markupBps: number;
  roundingStepKobo: string;
  fixedOverrideKobo: string | null;
  isActive: boolean;
}

export interface FxPreviewRow {
  usd: number;
  landedCostKobo: string;
  retailKobo: string;
  grossMarginPct: number;
  costGuardOk: boolean;
}

export interface FxData {
  fx: {
    baseRateMicroNgN: string;
    baseRateNgnPerUsd: number;
    spreadBps: number;
    spreadPct: number;
    manualOverrideMicroNgN: string | null;
    effectiveFxMicroNgN: string;
    effectiveNgnPerUsd: number;
    source: string;
    fetchedAt: string | null;
    staleBeyond24h: boolean;
  };
  pricingTiers: PricingTier[];
  previewCalculator: FxPreviewRow[];
}

export interface FxPatchResult {
  ok: boolean;
  effectiveFxMicroNgN: string;
  effectiveNgnPerUsd: number;
}

export interface ProviderBalance {
  currency: string;
  balanceMinor: string;
  fetchedAt: string;
  ageMs: number;
  stale: boolean;
}

export interface ProviderRow {
  provider: string;
  isEnabled: boolean;
  effectiveMode: string;
  modeOverride: string | null;
  envMode: string;
  consecutiveFailures: number;
  inCooldown: boolean;
  cooldownUntil: string | null;
  balance: ProviderBalance | null;
}

export interface ProvidersData {
  providers: ProviderRow[];
}

export interface ProviderPatchResult {
  ok: boolean;
  provider: string;
  isEnabled: boolean;
  modeOverride: string | null;
  effectiveMode: string;
}

export interface AuditEvent {
  id: string;
  orderId: string;
  fromProvider: string;
  toProvider: string;
  reason: string;
  detail: unknown;
  createdAt: string;
}

export interface AuditData {
  total: number;
  limit: number;
  offset: number;
  events: AuditEvent[];
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class OverwatchHttpError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "OverwatchHttpError";
    this.status = status;
  }
}

/** 401/403 — session expired, or the user lost staff role / 2FA. */
export class OverwatchAuthError extends OverwatchHttpError {
  constructor(message: string, status: number) {
    super(message, status);
    this.name = "OverwatchAuthError";
  }
}

export function isOverwatchAuthError(e: unknown): e is OverwatchAuthError {
  return e instanceof OverwatchAuthError;
}

// ---------------------------------------------------------------------------
// Fetch helper
// ---------------------------------------------------------------------------

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const body: unknown = await res.json();
    if (
      body &&
      typeof body === "object" &&
      "error" in body &&
      typeof (body as { error: unknown }).error === "string"
    ) {
      return (body as { error: string }).error;
    }
  } catch {
    // non-JSON body — fall through to the generic message
  }
  return `Request failed (${res.status})`;
}

/**
 * Fetch a JSON Overwatch endpoint. Throws OverwatchAuthError on 401/403 and
 * OverwatchHttpError on any other non-2xx response.
 */
export async function overwatchFetch<T>(
  input: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(input, {
    ...init,
    headers: { Accept: "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    const message = await parseErrorMessage(res);
    if (res.status === 401 || res.status === 403) {
      throw new OverwatchAuthError(message, res.status);
    }
    throw new OverwatchHttpError(message, res.status);
  }
  return (await res.json()) as T;
}

// ---------------------------------------------------------------------------
// Endpoint wrappers
// ---------------------------------------------------------------------------

export function getKpi(): Promise<KpiData> {
  return overwatchFetch<KpiData>("/api/overwatch/kpi");
}

export function getSolvency(): Promise<SolvencyData> {
  return overwatchFetch<SolvencyData>("/api/overwatch/solvency");
}

export interface RefundFilters {
  /** "all" | "otp" | "smm" */
  type?: string;
  /** comma-separated statuses */
  status?: string;
  from?: string;
  to?: string;
  limit?: number;
}

function refundSearchParams(f: RefundFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (f.type && f.type !== "all") params.set("type", f.type);
  if (f.status?.trim()) params.set("status", f.status.trim());
  if (f.from) params.set("from", f.from);
  if (f.to) params.set("to", f.to);
  if (f.limit) params.set("limit", String(f.limit));
  return params;
}

export function getRefunds(filters: RefundFilters): Promise<RefundsData> {
  const qs = refundSearchParams(filters).toString();
  return overwatchFetch<RefundsData>(
    `/api/overwatch/refunds${qs ? `?${qs}` : ""}`,
  );
}

/** URL for the CSV export download (Content-Disposition attachment). */
export function refundsCsvUrl(filters: RefundFilters): string {
  const params = refundSearchParams(filters);
  params.set("format", "csv");
  return `/api/overwatch/refunds?${params.toString()}`;
}

export function getFx(): Promise<FxData> {
  return overwatchFetch<FxData>("/api/overwatch/fx");
}

export interface FxPatchBody {
  spread_bps?: number;
  manual_override_micro_ngn?: string | null;
  base_rate_micro_ngn?: string;
}

export function patchFx(body: FxPatchBody): Promise<FxPatchResult> {
  return overwatchFetch<FxPatchResult>("/api/overwatch/fx", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export interface PricingRule {
  id: string;
  category: string;
  tier: string;
  serviceKey: string | null;
  countryCode: number | null;
  flatFeeKobo: string;
  markupBps: number;
  roundingStepKobo: string;
  fixedOverrideKobo: string | null;
  isActive: boolean;
  updatedAt: string;
}

export interface PricingData {
  rules: PricingRule[];
}

/** PATCH body — identity fields (category/tier/serviceKey/countryCode) are
 * immutable and must never be sent; the route rejects them with 400. */
export interface PricingPatchBody {
  id: string;
  flatFeeKobo?: string;
  markupBps?: number;
  roundingStepKobo?: string;
  fixedOverrideKobo?: string | null;
  isActive?: boolean;
}

export interface PricingPatchResult {
  ok: true;
  rule: PricingRule;
}

export function getPricing(): Promise<PricingData> {
  return overwatchFetch<PricingData>("/api/overwatch/pricing");
}

export function patchPricing(body: PricingPatchBody): Promise<PricingPatchResult> {
  return overwatchFetch<PricingPatchResult>("/api/overwatch/pricing", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function getProviders(): Promise<ProvidersData> {
  return overwatchFetch<ProvidersData>("/api/overwatch/providers");
}

export interface ProviderPatchBody {
  provider: string;
  is_enabled?: boolean;
  /** "mock" | "live_test" | "live" | null (null = follow env) */
  mode_override?: string | null;
}

export function patchProviders(body: ProviderPatchBody): Promise<ProviderPatchResult> {
  return overwatchFetch<ProviderPatchResult>("/api/overwatch/providers", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export interface AuditFilters {
  provider?: string;
  reason?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export function getAudit(filters: AuditFilters): Promise<AuditData> {
  const params = new URLSearchParams();
  if (filters.provider && filters.provider !== "all") {
    params.set("provider", filters.provider);
  }
  if (filters.reason?.trim()) params.set("reason", filters.reason.trim());
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.limit) params.set("limit", String(filters.limit));
  if (filters.offset) params.set("offset", String(filters.offset));
  const qs = params.toString();
  return overwatchFetch<AuditData>(`/api/overwatch/audit${qs ? `?${qs}` : ""}`);
}

/** The five upstream providers this console manages. */
export const PROVIDER_NAMES = [
  "herosms",
  "tigersms",
  "smspool",
  "jap",
  "morethanpanel",
] as const;

// ---------------------------------------------------------------------------
// BigInt-safe money formatting
// ---------------------------------------------------------------------------

function groupDigits(s: string): string {
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * Format a kobo amount (decimal string, bigint-safe) as ₦1,234.56.
 * Returns "—" for unparseable input.
 */
export function formatKobo(kobo: string | bigint): string {
  let k: bigint;
  try {
    k = typeof kobo === "bigint" ? kobo : BigInt(kobo.trim());
  } catch {
    return "—";
  }
  const neg = k < 0n;
  const abs = neg ? -k : k;
  const naira = groupDigits((abs / 100n).toString());
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${neg ? "-" : ""}₦${naira}.${frac}`;
}

/** Format an integer USD-cent amount (bigint-safe) as $1,234.56. */
export function formatUsdCents(cents: number | string | bigint): string {
  let c: bigint;
  try {
    c = BigInt(Math.trunc(Number(cents)));
  } catch {
    return "—";
  }
  const neg = c < 0n;
  const abs = neg ? -c : c;
  const dollars = groupDigits((abs / 100n).toString());
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${neg ? "-" : ""}$${dollars}.${frac}`;
}

/**
 * Format a provider balanceMinor. OTP providers store integer USD cents;
 * SMM providers (jap / morethanpanel) store micro-USD (÷10_000 = cents).
 */
export function formatProviderBalance(
  provider: string,
  balanceMinor: string,
  currency: string,
): string {
  if (currency !== "USD") return `${balanceMinor} ${currency}`;
  try {
    const minor = BigInt(balanceMinor.trim());
    const cents =
      provider === "jap" || provider === "morethanpanel"
        ? minor / 10_000n
        : minor;
    return formatUsdCents(cents);
  } catch {
    return "—";
  }
}

const MICRO_PER_NGN = 1_000_000n;

/**
 * Convert a decimal ₦/$ rate string ("1400", "1400.25") to a micro-NGN
 * BigInt string ("1400000000", "1400250000"). Returns null if invalid.
 * At most 6 decimal places (micro precision).
 */
export function ngnToMicroNgn(ngn: string): string | null {
  const m = ngn.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(m)) return null;
  const [whole, frac = ""] = m.split(".");
  const fracPadded = frac.padEnd(6, "0");
  try {
    const micro = BigInt(whole) * MICRO_PER_NGN + BigInt(fracPadded);
    return micro.toString();
  } catch {
    return null;
  }
}

/**
 * Split a micro-NGN string into grouped naira + fractional digits for
 * display ("1568000000" → { naira: "1,568", frac: "" }).
 * Returns null if unparseable.
 */
export function microNgnToNgnParts(
  micro: string,
): { naira: string; frac: string } | null {
  try {
    const m = BigInt(micro.trim());
    const neg = m < 0n;
    const abs = neg ? -m : m;
    const naira = groupDigits((abs / MICRO_PER_NGN).toString());
    const fracFull = (abs % MICRO_PER_NGN).toString().padStart(6, "0");
    // Trim trailing zeros for a clean readout, keep at least nothing.
    const frac = fracFull.replace(/0+$/, "");
    return { naira: `${neg ? "-" : ""}${naira}`, frac };
  } catch {
    return null;
  }
}

/** ₦1,568 (or ₦1,568.25) from a micro-NGN string; "—" if unparseable. */
export function formatMicroNgn(micro: string): string {
  const parts = microNgnToNgnParts(micro);
  if (!parts) return "—";
  return parts.frac ? `₦${parts.naira}.${parts.frac}` : `₦${parts.naira}`;
}

/** Grouped plain integer for counts (bigint-safe, never float). */
export function formatCount(n: number): string {
  return groupDigits(String(Math.trunc(n)));
}

// ---------------------------------------------------------------------------
// Time helpers (display only — safe for Date math)
// ---------------------------------------------------------------------------

/** "just now" / "5m ago" / "3h ago" / "2d ago" from an ISO timestamp. */
export function formatAge(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diffMs = Date.now() - then;
  if (diffMs < 0) return "just now";
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

/** Locale date+time for title attributes / absolute readouts. */
export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString();
}
