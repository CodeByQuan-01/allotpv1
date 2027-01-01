import { z } from "zod";
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  type OtpProvider,
  type BalanceResult,
  type BoughtNumber,
  type BuyNumberParams,
  type CancelResult,
  type OrderStatusResult,
  type OrderStatus,
  ProviderError,
  fetchWithTimeout,
  getProviderMode,
  parseUsdStringToCents,
  smspoolPurchaseResponseSchema,
  smspoolCancelResultSchema,
  smspoolBalanceSchema,
  OTP_TIMEOUT_MS,
} from "./types";

/**
 * Verify X-SMSPool-Signature.
 * Format: t=<unix time>,v1=<hex HMAC-SHA256 of "<t>.<rawBody>">
 * 5-minute replay window. Accept if ANY v1= matches (rotation-safe, like Bachs).
 */
export function verifySmspoolSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
  replayWindowSeconds = 300,
): boolean {
  if (!signatureHeader) return false;

  const now = Math.floor(Date.now() / 1000);
  const entries = signatureHeader.split(",");

  // Find timestamp
  let timestamp: number | null = null;
  for (const entry of entries) {
    const [key, value] = entry.trim().split("=");
    if (key === "t") {
      const parsed = parseInt(value, 10);
      if (!isNaN(parsed)) timestamp = parsed;
    }
  }
  if (timestamp === null) return false;

  // 5-min replay window
  if (Math.abs(now - timestamp) > replayWindowSeconds) return false;

  // Verify any v1= signature matches
  const payload = `${timestamp}.${rawBody}`;
  const expected = createHmac("sha256", secret).update(payload).digest("hex");

  for (const entry of entries) {
    const [key, value] = entry.trim().split("=");
    if (key !== "v1") continue;
    try {
      const expectedBuf = Buffer.from(expected, "hex");
      const receivedBuf = Buffer.from(value, "hex");
      if (expectedBuf.length === receivedBuf.length && timingSafeEqual(expectedBuf, receivedBuf)) {
        return true;
      }
    } catch {
      // invalid hex, skip
    }
  }

  return false;
}

/**
 * SMSPool (OTP-C, Tertiary) — Native REST API.
 *
 * Base URL: https://api.smspool.net (application/x-www-form-urlencoded POST).
 * Auth: Authorization: Bearer <SMSPOOL_API_KEY> (never in the URL).
 *
 * Critical quirks:
 * - Always send response=v2 so every response uses one uniform shape.
 * - Read integer cost_in_cents (not string cost) to avoid float conversion bugs.
 * - Idempotency-Key header mandatory on /purchase/sms (24h replay, Idempotent-Replay: true).
 * - Cancel trap: BOTH refunded AND archived cancels return HTTP 200 success:1.
 *   Always inspect action: "refunded" → refunded; "archived" → code arrived, NO refund.
 * - Never trust res.ok alone — check BOTH !res.ok AND data.success === 0.
 * - Switch on typed `type`, never on `message` text.
 * - Retry 400 "cannot be cancelled yet" on 15s/30s/60s delayed backoff.
 */

const SMSPOOL_LIVE_URL = "https://api.smspool.net";
// Read at call time (not import time) so tests can point at ephemeral ports.
function smspoolMockUrl(): string {
  return process.env.SMSPOOL_MOCK_URL ?? "http://localhost:9103";
}

// /sms/check statuses
const CHECK_PENDING = 1;
const CHECK_COMPLETE = 3;
const CHECK_REFUNDED = 6;

export class SmsPoolProvider implements OtpProvider {
  readonly name = "smspool" as const;
  readonly mode = getProviderMode("smspool");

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
   * Checks BOTH !res.ok AND data.success === 0 (mixed HTTP 200 failures).
   */
  private async post<T>(path: string, body: Record<string, string | number>, headers: Record<string, string> = {}): Promise<T> {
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

  async getBalance(): Promise<BalanceResult> {
    const data = await this.post<{ balance: string }>("/request/balance", {});
    const parsed = smspoolBalanceSchema.safeParse(data);
    if (!parsed.success) {
      throw new ProviderError("unknown", `SMSPool balance: unexpected shape`, undefined, "smspool");
    }
    return {
      provider: "smspool",
      currency: "usd",
      balanceMinor: parseUsdStringToCents(parsed.data.balance),
      fetchedAt: new Date(),
    };
  }

  /**
   * Health check: GET /up (no auth) returns 200 {"status":"ok","db":true,"cache":true}
   * or 503 {"status":"degraded",...}.
   */
  async health(): Promise<{ ok: boolean; status: string }> {
    try {
      const response = await fetchWithTimeout(`${this.baseUrl}/up`, {}, 5000);
      const data = (await response.json()) as { status?: string };
      return { ok: response.ok && data.status === "ok", status: data.status ?? "unknown" };
    } catch {
      return { ok: false, status: "unreachable" };
    }
  }

  async buyNumber(params: BuyNumberParams): Promise<BoughtNumber> {
    const quantity = params.quantity ?? 1;

    // Mandatory Idempotency-Key header (order UUID); 24h replay window
    const idempotencyKey = `allotp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    const data = await this.post<unknown>(
      "/purchase/sms",
      {
        // Always send response=v2 for uniform shape
        response: "v2",
        service: params.service,
        country: params.country,
        quantity,
        ...(params.maxPriceMinor !== undefined ? { max_price: (params.maxPriceMinor / 100).toFixed(2) } : {}),
      },
      { "Idempotency-Key": idempotencyKey },
    );

    const parsed = smspoolPurchaseResponseSchema.safeParse(data);
    if (!parsed.success) {
      // success:0 already handled in post(); this is a shape mismatch
      throw new ProviderError("unknown", `SMSPool purchase: unexpected v2 shape`, undefined, "smspool");
    }

    const order = parsed.data.orders?.[0];
    if (!order) {
      // No orders returned — treat as out of stock / price not found
      const msg = parsed.data.message ?? "";
      if (msg.toLowerCase().includes("stock")) {
        throw new ProviderError("OUT_OF_STOCK", "SMSPool: no numbers in stock", 422, "smspool");
      }
      throw new ProviderError("OUT_OF_STOCK", `SMSPool purchase returned no orders: ${msg}`, 422, "smspool");
    }

    return {
      provider: "smspool",
      orderId: String(order.id),
      phoneNumber: order.phone_number ?? "",
      // Read integer cost_in_cents (not string cost) to avoid float bugs
      costMinor: order.cost_in_cents,
    };
  }

  async getStatus(orderId: string): Promise<OrderStatusResult> {
    // Targeted single-order reconciliation via /sms/check
    const data = await this.post<unknown>("/sms/check", { orderid: Number(orderId) });

    const checkSchema = z.object({
      orderid: z.number().optional(),
      status: z.number().optional(),
      code: z.string().optional(),
      sms: z.string().optional(),
      full_sms: z.string().optional(),
    });
    const parsed = checkSchema.safeParse(data);
    if (!parsed.success) {
      throw new ProviderError("unknown", `SMSPool /sms/check: unexpected shape`, undefined, "smspool");
    }

    let status: OrderStatus;
    switch (parsed.data.status) {
      case CHECK_PENDING:
        status = "pending";
        break;
      case CHECK_COMPLETE:
        status = "received";
        break;
      case CHECK_REFUNDED:
        status = "refunded";
        break;
      default:
        status = "failed";
    }

    return {
      provider: "smspool",
      orderId,
      status,
      code: parsed.data.code,
      fullSms: parsed.data.full_sms ?? parsed.data.sms,
    };
  }

  /**
   * Batch polling: POST /request/active returns all active orders at once.
   * Prefer this over hammering per-order /sms/check at high volume.
   */
  async getActiveOrders(): Promise<Array<{ id: number; status: number; code?: string }>> {
    const data = await this.post<unknown>("/request/active", {});
    const activeSchema = z.array(
      z.object({
        id: z.number(),
        status: z.number(),
        code: z.string().optional(),
      }),
    );
    const parsed = activeSchema.safeParse(data);
    if (!parsed.success) {
      // P2-8: keep returning [] for resilience, but LOG the shape drift —
      // otherwise a SMSPool API change silently stops batch polling and
      // smspool orders only resolve via webhook (or never).
      console.error(
        "[smspool] /request/active failed schema validation:",
        parsed.error.issues.slice(0, 3),
      );
      return [];
    }
    return parsed.data;
  }

  async cancel(orderId: string): Promise<CancelResult> {
    /**
     * CRITICAL TRAP: Both a refunded cancel AND a late cancel on an order that
     * already received its SMS return HTTP 200 with success: 1.
     * Always inspect `action`:
     * - "refunded" → cancelled and refunded
     * - "archived" → code had already arrived; NO refund issued
     */
    try {
      const data = await this.post<unknown>("/sms/cancel", { orderids: orderId });

      const parsed = smspoolCancelResultSchema.safeParse(data);
      if (parsed.success) {
        const action = parsed.data.action;
        if (action === "refunded") {
          return { provider: "smspool", orderId, action: "refunded", refunded: true, retryLater: false };
        }
        if (action === "archived") {
          // Code already arrived — NO refund
          return { provider: "smspool", orderId, action: "archived", refunded: false, retryLater: false };
        }
      }

      return { provider: "smspool", orderId, refunded: false, retryLater: false };
    } catch (error) {
      // Retry 400 "Your order cannot be cancelled yet" on delayed backoff — never fail permanently
      if (error instanceof ProviderError) {
        const msg = error.message.toLowerCase();
        if (msg.includes("cannot be cancelled yet") || msg.includes("cancel")) {
          return { provider: "smspool", orderId, refunded: false, retryLater: true };
        }
      }
      throw error;
    }
  }
}
