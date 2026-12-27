import { z } from "zod";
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
  readJsonResponse,
  getProviderMode,
  parseUsdStringToCents,
  OTP_TIMEOUT_MS,
} from "./types";

/**
 * Tiger SMS (OTP-B, Secondary).
 *
 * Base URL: https://api.tiger-sms.com/stubs/handler_api.php (GET/POST, api_key=<TIGERSMS_API_KEY>).
 *
 * Quirk: V1 endpoints return plain-text tokens (ACCESS_NUMBER:<id>:<phone>,
 * NO_NUMBERS, NO_BALANCE, EARLY_CANCEL_DENIED, STATUS_WAIT_CODE), never JSON.
 * Parse raw text first (or use setStatusV2 for JSON status updates).
 *
 * Always send a numeric country code (country=any returns BAD_COUNTRY).
 * Supports maxPrice and providerIds/exceptProviderIds.
 */

const TIGERSMS_LIVE_URL = "https://api.tiger-sms.com/stubs/handler_api.php";
// Read at call time (not import time) so tests can point at ephemeral ports.
function tigersmsMockUrl(): string {
  return process.env.TIGERSMS_MOCK_URL ?? "http://localhost:9102/stubs/handler_api.php";
}

export class TigerSmsProvider implements OtpProvider {
  readonly name = "tigersms" as const;
  readonly mode = getProviderMode("tigersms");

  private get baseUrl(): string {
    return this.mode === "mock" ? tigersmsMockUrl() : TIGERSMS_LIVE_URL;
  }

  private get apiKey(): string {
    const key = process.env.TIGERSMS_API_KEY ?? "";
    if (!key && this.mode !== "mock") {
      throw new ProviderError("INVALID_KEY", "TIGERSMS_API_KEY is not set", 401, "tigersms");
    }
    return key || "mock_key";
  }

  private async call(action: string, params: Record<string, string | number> = {}): Promise<unknown> {
    const query = new URLSearchParams({
      api_key: this.apiKey,
      action,
      ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
    });
    const response = await fetchWithTimeout(`${this.baseUrl}?${query.toString()}`, {}, OTP_TIMEOUT_MS);
    return readJsonResponse(response, "tigersms");
  }

  /** Extract raw text from a response that may be JSON-wrapped plain text. */
  private rawText(data: unknown): string {
    if (typeof data === "string") return data.trim();
    // JSON.parse("100.00") → number 100 (plain-text numeric tokens lose their string form)
    if (typeof data === "number") return String(data);
    if (typeof data === "object" && data !== null && "__rawText" in data) {
      return String((data as { __rawText: unknown }).__rawText).trim();
    }
    return "";
  }

  async getBalance(): Promise<BalanceResult> {
    const data = await this.call("getBalance");
    const raw = this.rawText(data);

    // Tiger getBalance may return plain text like "100.00" or JSON
    if (raw === "NO_BALANCE") {
      throw new ProviderError("NO_BALANCE", "Tiger SMS: no balance", 200, "tigersms");
    }

    const balanceSchema = z.union([
      z.string().regex(/^\d+(\.\d{1,2})?$/),
      z.object({ balance: z.union([z.string(), z.number()]) }),
    ]);
    const parsed = balanceSchema.safeParse(raw || data);

    if (parsed.success) {
      const balanceStr =
        typeof parsed.data === "string"
          ? parsed.data
          : String((parsed.data as { balance: string | number }).balance);
      return {
        provider: "tigersms",
        currency: "usd",
        balanceMinor: parseUsdStringToCents(balanceStr),
        fetchedAt: new Date(),
      };
    }

    throw new ProviderError("unknown", `Tiger SMS getBalance: unexpected shape: ${raw || JSON.stringify(data).slice(0, 200)}`, undefined, "tigersms");
  }

  async buyNumber(params: BuyNumberParams): Promise<BoughtNumber> {
    // Always send a numeric country code (country=any returns BAD_COUNTRY)
    if (!Number.isInteger(params.country) || params.country <= 0) {
      throw new ProviderError("BAD_COUNTRY", "Tiger SMS requires a numeric country code", 400, "tigersms");
    }

    const data = await this.call("getNumber", {
      service: params.service,
      country: params.country,
      ...(params.maxPriceMinor !== undefined ? { maxPrice: (params.maxPriceMinor / 100).toFixed(2) } : {}),
    });

    const raw = this.rawText(data);

    // Parse V1 plain-text tokens — never JSON
    const accessMatch = raw.match(/^ACCESS_NUMBER:(\d+):([\d+]+)/);
    if (accessMatch) {
      return {
        provider: "tigersms",
        orderId: accessMatch[1],
        phoneNumber: accessMatch[2],
        costMinor: params.maxPriceMinor ?? 0, // V1 doesn't return actual price; use max as ceiling
      };
    }

    if (raw === "NO_NUMBERS") {
      throw new ProviderError("NO_NUMBERS", "Tiger SMS: no numbers available", 200, "tigersms");
    }
    if (raw === "NO_BALANCE") {
      throw new ProviderError("NO_BALANCE", "Tiger SMS: no balance", 200, "tigersms");
    }
    if (raw === "BAD_COUNTRY") {
      throw new ProviderError("BAD_COUNTRY", "Tiger SMS: bad country code", 200, "tigersms");
    }

    throw new ProviderError("unknown", `Tiger SMS getNumber: unexpected token: ${raw.slice(0, 200)}`, undefined, "tigersms");
  }

  async getStatus(orderId: string): Promise<OrderStatusResult> {
    const data = await this.call("getStatus", { orderId });
    const raw = this.rawText(data);

    // V1 plain-text status tokens
    if (raw === "STATUS_WAIT_CODE") {
      return { provider: "tigersms", orderId, status: "pending" };
    }

    const okMatch = raw.match(/^STATUS_OK:(.+)$/);
    if (okMatch) {
      return { provider: "tigersms", orderId, status: "received", code: okMatch[1], fullSms: okMatch[1] };
    }

    const cancelMatch = raw.match(/^STATUS_CANCEL:(.*)$/);
    if (cancelMatch) {
      return {
        provider: "tigersms",
        orderId,
        status: "refunded",
        code: cancelMatch[1] || undefined,
        fullSms: cancelMatch[1] || undefined,
      };
    }

    if (raw === "STATUS_REJECTED") {
      return { provider: "tigersms", orderId, status: "cancelled" };
    }

    throw new ProviderError("unknown", `Tiger SMS getStatus: unexpected token: ${raw.slice(0, 200)}`, undefined, "tigersms");
  }

  async cancel(orderId: string): Promise<CancelResult> {
    const data = await this.call("setStatus", { status: 8, orderId });
    const raw = this.rawText(data);

    if (raw === "EARLY_CANCEL_DENIED") {
      // Code already arrived — cancellation denied, no refund
      return { provider: "tigersms", orderId, refunded: false, retryLater: false };
    }

    const cancelMatch = raw.match(/^CANCEL_ANSWER:(\d+)$/);
    if (cancelMatch) {
      return { provider: "tigersms", orderId, refunded: cancelMatch[1] === "1", retryLater: false };
    }

    return { provider: "tigersms", orderId, refunded: false, retryLater: false };
  }
}
