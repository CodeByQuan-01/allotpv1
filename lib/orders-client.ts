import { ApiError } from "@/lib/api-client";

/**
 * Typed browser client for the live order APIs:
 *   GET  /api/orders        POST /api/orders        (OTP)
 *   GET  /api/smm-orders    POST /api/smm-orders    (SMM)
 *
 * Money rule: charged/refunded amounts are integer kobo strings (bigint) —
 * format with `formatKobo`, never float math. Both GET payloads are already
 * anonymized server-side (no provider names, no upstream costs).
 */

export type OtpOrderStatus =
  | "pending"
  | "canceling"
  | "received"
  | "captured"
  | "released"
  | "refunded"
  | "expired"
  | "cancelled"
  | "needs_reconcile";

export type OtpOrder = {
  id: string;
  status: OtpOrderStatus | string;
  /** Amount charged in integer kobo (string). */
  chargedKobo: string;
  /** Refund/cancel reason code, e.g. no_sms_received | otp_expired. */
  reasonCode: string | null;
  /** Delivered OTP code, when received. */
  otpCode: string | null;
  /** Phone number that received the SMS, when assigned. */
  phoneNumber: string | null;
  /**
   * Estimated expiry deadline (ISO 8601), non-null only while the order is
   * pending/canceling: anchor (dispatched or created) + 20 minutes. An
   * estimate for countdown UI — server polling stays the source of truth.
   */
  expiresAt: string | null;
  /** ISO 8601 timestamp. */
  createdAt: string;
  /** ISO 8601 timestamp. */
  updatedAt: string;
};

export type SmmOrderStatus =
  | "pending"
  | "in_progress"
  | "processing"
  | "completed"
  | "partial"
  | "canceled"
  | "needs_reconcile";

export type SmmOrder = {
  id: string;
  status: SmmOrderStatus | string;
  /** Metric key, e.g. instagram_followers. */
  metric: string;
  /** Customer-safe catalog service name, or null for legacy rows. */
  serviceName: string | null;
  /** Target link submitted with the order. */
  link: string;
  /** Quantity ordered (bigint serialized as string). */
  quantity: string;
  /** Panel-reported starting count for the metric, or null (legacy rows). */
  startCount: string | null;
  /** Units still undelivered (bigint serialized as string), or null. */
  remains: string | null;
  /**
   * Units delivered so far — quantity − remains, clamped to [0, quantity]
   * (bigint serialized as string), or null when unknown.
   */
  delivered: string | null;
  /** Amount charged in integer kobo (string). */
  chargedKobo: string;
  /** Refunded amount in integer kobo (string), or null. */
  refundedKobo: string | null;
  reasonCode: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateOtpOrderInput = {
  serviceKey: string;
  country?: number;
  quantity?: number;
};

export type CreateOtpOrderResult = {
  orderId: string;
  status: string;
  /** Amount held/charged in integer kobo (string). */
  chargedKobo: string;
};

export type CreateSmmOrderInput = {
  smmServiceId: string;
  link: string;
  quantity: number;
};

export type CreateSmmOrderResult = {
  orderId: string;
  status: string;
  /** Amount held/charged in integer kobo (string). */
  chargedKobo: string;
};

type RequestOptions = {
  /** Abort signal so pollers can cancel stale/background requests. */
  signal?: AbortSignal;
};

async function requestJson<T>(
  path: string,
  body?: unknown,
  options?: RequestOptions,
): Promise<T> {
  const isPost = body !== undefined;
  const res = await fetch(path, {
    method: isPost ? "POST" : "GET",
    headers: isPost
      ? { Accept: "application/json", "Content-Type": "application/json" }
      : { Accept: "application/json" },
    body: isPost ? JSON.stringify(body) : undefined,
    // Order history must always be fresh — never serve a cached poll response.
    cache: "no-store",
    signal: options?.signal,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, data);
  }
  return data as T;
}

/** GET /api/orders — the signed-in user's OTP order history (newest first). */
export async function fetchOtpOrders(
  limit = 50,
  options?: RequestOptions,
): Promise<OtpOrder[]> {
  const body = await requestJson<{ orders?: OtpOrder[] }>(
    `/api/orders?limit=${limit}`,
    undefined,
    options,
  );
  return Array.isArray(body.orders) ? body.orders : [];
}

/** GET /api/smm-orders — the signed-in user's SMM order history. */
export async function fetchSmmOrders(
  limit = 50,
  options?: RequestOptions,
): Promise<SmmOrder[]> {
  const body = await requestJson<{ orders?: SmmOrder[] }>(
    `/api/smm-orders?limit=${limit}`,
    undefined,
    options,
  );
  return Array.isArray(body.orders) ? body.orders : [];
}

/**
 * POST /api/orders — buy an OTP number (places a wallet hold, dispatches).
 * Error statuses: 401 unauth, 403 unverified, 402 insufficient balance,
 * 404 unknown service, 422 price guard, 429 rate limit, 503 out of stock.
 */
export async function createOtpOrder(
  input: CreateOtpOrderInput,
): Promise<CreateOtpOrderResult> {
  return requestJson<CreateOtpOrderResult>("/api/orders", input);
}

/**
 * POST /api/smm-orders — create an SMM order (link validation + hold +
 * dispatch). Error statuses: 401, 403, 400 (bad link/quantity),
 * 402 insufficient balance, 404 unknown service, 409 overlapping active
 * order, 422 price guard / uncurated service, 429 rate limit.
 */
export async function createSmmOrder(
  input: CreateSmmOrderInput,
): Promise<CreateSmmOrderResult> {
  return requestJson<CreateSmmOrderResult>("/api/smm-orders", input);
}
