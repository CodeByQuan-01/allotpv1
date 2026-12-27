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
  herosmsBalanceSchema,
  parseUsdStringToCents,
  OTP_TIMEOUT_MS,
} from "./types";

/**
 * HeroSMS (OTP-A, Primary).
 *
 * Base URL: https://hero-sms.com/stubs/handler_api.php (SMS-Activate compatible).
 * Auth: api_key=<HEROSMS_API_KEY> with action=getBalance, getNumberV2, getStatusV2, setStatus.
 *
 * Quirk: Validate response shape with Zod — never assume 200 OK means JSON
 * (gateway errors can return plain-text strings). Cancel via status=8 before
 * code arrival.
 *
 * Currency & funding: USD balance topped up manually via crypto.
 */

const HEROSMS_LIVE_URL = "https://hero-sms.com/stubs/handler_api.php";
// Read at call time (not import time) so tests can point at ephemeral ports.
function herosmsMockUrl(): string {
  return process.env.HEROSMS_MOCK_URL ?? "http://localhost:9101/stubs/handler_api.php";
}

// SMS-Activate compatible status codes
const STATUS_WAITING = 1;
const STATUS_RECEIVED = 2;
const STATUS_CANCELLED = 3;
const STATUS_REJECTED = 8;

export class HeroSmsProvider implements OtpProvider {
  readonly name = "herosms" as const;
  readonly mode = getProviderMode("herosms");

  private get baseUrl(): string {
    return this.mode === "mock" ? herosmsMockUrl() : HEROSMS_LIVE_URL;
  }

  private get apiKey(): string {
    const key = process.env.HEROSMS_API_KEY ?? "";
    if (!key && this.mode !== "mock") {
      throw new ProviderError("INVALID_KEY", "HEROSMS_API_KEY is not set", 401, "herosms");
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
    return readJsonResponse(response, "herosms");
  }

  async getBalance(): Promise<BalanceResult> {
    const data = await this.call("getBalance");
    // Gateway errors can return plain-text strings — validate shape
    const parsed = herosmsBalanceSchema.safeParse(data);
    if (!parsed.success) {
      // Might be a plain-text error string
      if (typeof data === "object" && data !== null && "__rawText" in data) {
        const raw = (data as { __rawText: string }).__rawText.trim();
        if (raw === "NO_BALANCE") {
          throw new ProviderError("NO_BALANCE", "HeroSMS: no balance", 200, "herosms");
        }
      }
      throw new ProviderError("unknown", `HeroSMS getBalance: unexpected shape: ${JSON.stringify(data).slice(0, 200)}`, undefined, "herosms");
    }
    const balanceStr = String(parsed.data.balance);
    return {
      provider: "herosms",
      currency: "usd",
      balanceMinor: parseUsdStringToCents(balanceStr),
      fetchedAt: new Date(),
    };
  }

  async buyNumber(params: BuyNumberParams): Promise<BoughtNumber> {
    const data = await this.call("getNumberV2", {
      service: params.service,
      country: params.country,
      ...(params.maxPriceMinor !== undefined ? { max_price: (params.maxPriceMinor / 100).toFixed(2) } : {}),
    });

    // Validate with Zod — never assume 200 OK means JSON
    const purchaseSchema = z.object({
      order_id: z.union([z.number(), z.string()]),
      phone_number: z.string(),
      price: z.union([z.string(), z.number()]).optional(),
      num: z.string().optional(),
    });
    const parsed = purchaseSchema.safeParse(data);

    if (!parsed.success) {
      // Check for plain-text error tokens
      if (typeof data === "object" && data !== null && "__rawText" in data) {
        const raw = (data as { __rawText: string }).__rawText.trim();
        if (raw === "NO_NUMBERS") throw new ProviderError("NO_NUMBERS", "HeroSMS: no numbers available", 200, "herosms");
        if (raw === "NO_BALANCE") throw new ProviderError("NO_BALANCE", "HeroSMS: no balance", 200, "herosms");
      }
      throw new ProviderError("unknown", `HeroSMS getNumberV2: unexpected shape: ${JSON.stringify(data).slice(0, 200)}`, undefined, "herosms");
    }

    const orderId = String(parsed.data.order_id);
    const phoneNumber = parsed.data.phone_number ?? parsed.data.num ?? "";
    const priceStr = parsed.data.price !== undefined ? String(parsed.data.price) : "0";

    return {
      provider: "herosms",
      orderId,
      phoneNumber,
      costMinor: parseUsdStringToCents(priceStr),
    };
  }

  async getStatus(orderId: string): Promise<OrderStatusResult> {
    const data = await this.call("getStatusV2", { orderId });

    const statusSchema = z.object({
      status: z.number(),
      code: z.string().optional(),
      sms: z.string().optional(),
      full_sms: z.string().optional(),
    });
    const parsed = statusSchema.safeParse(data);

    if (!parsed.success) {
      throw new ProviderError("unknown", `HeroSMS getStatusV2: unexpected shape: ${JSON.stringify(data).slice(0, 200)}`, undefined, "herosms");
    }

    let status: OrderStatus;
    switch (parsed.data.status) {
      case STATUS_WAITING:
        status = "pending";
        break;
      case STATUS_RECEIVED:
        status = "received";
        break;
      case STATUS_CANCELLED:
        status = "refunded";
        break;
      case STATUS_REJECTED:
        status = "cancelled";
        break;
      default:
        status = "failed";
    }

    return {
      provider: "herosms",
      orderId,
      status,
      code: parsed.data.code,
      fullSms: parsed.data.full_sms ?? parsed.data.sms,
    };
  }

  async cancel(orderId: string): Promise<CancelResult> {
    // Cancel via status=8 before code arrival
    const data = await this.call("setStatus", { status: 8, orderId });

    // Response may be plain text ("cancel_answer":1 or similar) or JSON
    if (typeof data === "object" && data !== null) {
      const cancelSchema = z.object({
        cancel_answer: z.union([z.number(), z.string()]).optional(),
        message: z.string().optional(),
      });
      const parsed = cancelSchema.safeParse(data);
      if (parsed.success) {
        const accepted = parsed.data.cancel_answer === 1 || parsed.data.cancel_answer === "1";
        return {
          provider: "herosms",
          orderId,
          refunded: accepted,
          retryLater: false,
        };
      }
    }

    if (typeof data === "object" && data !== null && "__rawText" in data) {
      const raw = (data as { __rawText: string }).__rawText.trim();
      if (raw === "EARLY_CANCEL_DENIED") {
        // Code already arrived — cancellation denied, no refund
        return { provider: "herosms", orderId, refunded: false, retryLater: false };
      }
    }

    return { provider: "herosms", orderId, refunded: false, retryLater: false };
  }
}
