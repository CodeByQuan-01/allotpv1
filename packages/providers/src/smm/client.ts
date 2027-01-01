import {
  type SmmProvider,
  type SmmProviderName,
  type SmService,
  type SmAddParams,
  type SmAddResult,
  type SmStatusResult,
  type SmCancelResult,
  type SmRefillResult,
  type SmBalanceResult,
  type SmOrderStatus,
  type SmmProviderMode,
  SmProviderError,
  classifySmmError,
  getSmmProviderMode,
  parseUsdToMicroUsd,
  smmServicesResponseSchema,
  smmAddResponseSchema,
  smmStatusSchema,
  smmBatchStatusResponseSchema,
  smmCancelBatchItemSchema,
  smmRefillBatchResponseSchema,
  smmBalanceSchema,
  SMM_TIMEOUT_MS,
} from "./types";

/**
 * Shared SMM Panel v2 client.
 *
 * JAP (SMM-A) and MoreThanPanel (SMM-B) both speak the SAME v2 protocol:
 * single POST /api/v2 (application/x-www-form-urlencoded) sending `key` and
 * `action` in the body; JSON responses.
 *
 * TLS Security Rule: keep STRICT TLS verification enabled in Node/fetch.
 * Do NOT copy JAP's PHP sample settings (CURLOPT_SSL_VERIFYPEER = 0, etc.).
 *
 * Error handling: inspect BOTH HTTP status and JSON body (data.error).
 * Validation returns ONE error at a time: service ID → quantity → balance.
 */
export abstract class SmPanelClient implements SmmProvider {
  abstract readonly name: SmmProviderName;

  protected abstract get baseUrl(): string;
  protected abstract get apiKey(): string;

  // Getter (not constructor-assigned) so it reads `name` AFTER the subclass
  // initializes it — abstract properties can't be accessed in the base constructor.
  get mode(): SmmProviderMode {
    return getSmmProviderMode(this.name);
  }

  /**
   * POST to the v2 endpoint with key + action in the form body.
   * Inspects BOTH HTTP status and JSON body (data.error).
   */
  protected async call(action: string, params: Record<string, string | number> = {}): Promise<unknown> {
    const form = new URLSearchParams({
      key: this.apiKey,
      action,
      ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
    });

    // P2-7: keep the abort timer armed until the body is FULLY read. The old
    // code cleared it once headers arrived, so a panel that sends headers then
    // stalls hung the caller (and pinned a worker tick) forever.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SMM_TIMEOUT_MS);
    let response: Response;
    let text: string;
    try {
      response = await fetch(this.baseUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        signal: controller.signal,
        // STRICT TLS verification (Node fetch default) — do NOT disable.
      });
      text = await response.text();
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new SmProviderError("timeout", `${this.name} request timed out`, undefined, this.name);
      }
      throw new SmProviderError("network_error", `${this.name} network error: ${String(error)}`, undefined, this.name);
    } finally {
      clearTimeout(timer);
    }

    // Parsing + error classification happen OUTSIDE the guarded scope so typed
    // SmProviderErrors thrown below are never re-wrapped as network errors.
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      if (response.status >= 500) {
        throw new SmProviderError("server_error", `${this.name} returned ${response.status}`, response.status, this.name);
      }
      throw new SmProviderError("unknown", `${this.name} non-JSON response: ${text.slice(0, 200)}`, response.status, this.name);
    }

    if (response.status >= 500) {
      throw new SmProviderError("server_error", `${this.name} returned ${response.status}`, response.status, this.name);
    }

    // Inspect JSON body error envelope (often with HTTP 200)
    const obj = data as Record<string, unknown>;
    if (obj && typeof obj === "object" && typeof obj.error === "string") {
      throw classifySmmError(obj.error, response.status, this.name);
    }

    if (!response.ok) {
      throw classifySmmError(`HTTP ${response.status}`, response.status, this.name);
    }

    return data;
  }

  async getServices(): Promise<SmService[]> {
    const data = await this.call("services");
    const parsed = smmServicesResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new SmProviderError("unknown", `${this.name} services: unexpected shape`, undefined, this.name);
    }
    // v1 restricts strictly to type === "Default" (when type is present)
    return parsed.data.filter((s) => s.type === undefined || s.type === "Default");
  }

  async add(params: SmAddParams): Promise<SmAddResult> {
    const data = await this.call("add", {
      service: params.service,
      quantity: params.quantity,
      link: params.link,
      // v1: drip-feed DISABLED — do NOT send runs/interval
    });
    const parsed = smmAddResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new SmProviderError("unknown", `${this.name} add: unexpected shape`, undefined, this.name);
    }
    if ("error" in parsed.data) {
      throw classifySmmError(parsed.data.error, 200, this.name);
    }
    return { provider: this.name, orderId: parsed.data.order };
  }

  async getStatus(orderId: number): Promise<SmStatusResult> {
    const data = await this.call("status", { order: orderId });
    const parsed = smmStatusSchema.safeParse(data);
    if (!parsed.success) {
      throw new SmProviderError("unknown", `${this.name} status: unexpected shape`, undefined, this.name);
    }
    return {
      provider: this.name,
      orderId,
      status: normalizeStatus(parsed.data.status),
      startCount: parsed.data.start_count,
      remains: parsed.data.remains,
      charge: parsed.data.charge,
    };
  }

  /** Batch status: up to 100 IDs → object keyed by string order ID (NOT array). */
  async getBatchStatus(
    orderIds: number[],
  ): Promise<Record<string, SmStatusResult | { error: string }>> {
    if (orderIds.length === 0) return {};
    if (orderIds.length > 100) {
      throw new SmProviderError("incorrect_request", "Batch cap is 100 IDs", undefined, this.name);
    }
    const data = await this.call("status", { orders: orderIds.join(",") });
    const parsed = smmBatchStatusResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new SmProviderError("unknown", `${this.name} batch status: unexpected shape`, undefined, this.name);
    }
    const result: Record<string, SmStatusResult | { error: string }> = {};
    for (const [key, item] of Object.entries(parsed.data)) {
      if ("error" in item) {
        result[key] = { error: item.error };
      } else {
        result[key] = {
          provider: this.name,
          orderId: Number(key),
          status: normalizeStatus(item.status),
          startCount: item.start_count,
          remains: item.remains,
          charge: item.charge,
        };
      }
    }
    return result;
  }

  /**
   * Cancel: plural orders= ONLY (up to 100 IDs; pass 1-item list for one order).
   * cancel: 1 = request ACCEPTED, not refunded. Poll until Canceled/Partial.
   */
  async cancel(orderIds: number[]): Promise<SmCancelResult[]> {
    if (orderIds.length === 0) return [];
    if (orderIds.length > 100) {
      throw new SmProviderError("incorrect_request", "Cancel batch cap is 100 IDs", undefined, this.name);
    }
    const data = await this.call("cancel", { orders: orderIds.join(",") });
    // Response is an array with inline per-item { error }
    const arr = Array.isArray(data) ? data : [data];
    const results: SmCancelResult[] = [];
    for (const item of arr) {
      const parsed = smmCancelBatchItemSchema.safeParse(item);
      if (parsed.success) {
        if ("cancel" in parsed.data) {
          results.push({
            provider: this.name,
            orderId: parsed.data.order,
            accepted: parsed.data.cancel === 1,
          });
        } else if ("error" in parsed.data) {
          results.push({
            provider: this.name,
            orderId: parsed.data.order,
            accepted: false,
            error: parsed.data.error,
          });
        }
      }
    }
    return results;
  }

  /**
   * Refill: batch (orders=) returns array with per-item number or { error }.
   * Wire user-facing Refill button only where refill === true.
   */
  async refill(orderIds: number[]): Promise<SmRefillResult[]> {
    if (orderIds.length === 0) return [];
    const data = await this.call("refill", { orders: orderIds.join(",") });
    const parsed = smmRefillBatchResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new SmProviderError("unknown", `${this.name} refill: unexpected shape`, undefined, this.name);
    }
    return parsed.data.map((item) => {
      if (typeof item.refill === "object" && "error" in item.refill) {
        return { provider: this.name, orderId: item.order, success: false, error: item.refill.error };
      }
      return { provider: this.name, orderId: item.order, success: item.refill === 1 };
    });
  }

  async getBalance(): Promise<SmBalanceResult> {
    const data = await this.call("balance");
    const parsed = smmBalanceSchema.safeParse(data);
    if (!parsed.success) {
      throw new SmProviderError("unknown", `${this.name} balance: unexpected shape`, undefined, this.name);
    }
    // Always assert currency === "USD"
    if (parsed.data.currency && parsed.data.currency !== "USD") {
      throw new SmProviderError("unknown", `${this.name} balance: expected USD, got ${parsed.data.currency}`, undefined, this.name);
    }
    return {
      provider: this.name,
      currency: "USD",
      balanceMicroUsd: parseUsdToMicroUsd(parsed.data.balance),
      fetchedAt: new Date(),
    };
  }
}

/**
 * Normalize the 6-value lifecycle status. American "Canceled" (single l).
 * Panels may return variations; map defensively.
 */
export function normalizeStatus(raw: string): SmOrderStatus {
  const s = raw.trim();
  // Exact matches first
  if (s === "Canceled" || s === "Cancelled") return "Canceled";
  if (s === "Completed") return "Completed";
  if (s === "Partial") return "Partial";
  if (s === "Processing") return "Processing";
  if (s === "In progress") return "In progress";
  if (s === "Pending") return "Pending";
  // Defensive fallbacks
  const lower = s.toLowerCase();
  if (lower.includes("cancel")) return "Canceled";
  if (lower.includes("complet")) return "Completed";
  if (lower.includes("partial")) return "Partial";
  if (lower.includes("process")) return "Processing";
  if (lower.includes("progress")) return "In progress";
  return "Pending";
}
