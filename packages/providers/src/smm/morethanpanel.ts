import { type SmmProviderName } from "./types";
import { SmPanelClient } from "./client";

/**
 * SMM-B (Secondary / Backup): MoreThanPanel.
 *
 * POST https://morethanpanel.com/api/v2 (MORETHANPANEL_API_KEY, PROVIDER_MODE_MORETHANPANEL=mock|live_test|live).
 * Customer-facing label: "Option B — Backup". Provider name NEVER shown.
 *
 * Rate-limit guidance (Sept 4, 2026): no published headers/limits; concurrency
 * degrades latency more than volume. Send requests sequentially where practical,
 * batch up to 100 IDs, space polling batches ~1 second apart, keep concurrent
 * in-flight requests in single digits.
 *
 * JAP's terms prohibit refunding deposited panel balance back to your payment
 * method (unfulfilled/partial orders return to panel balance only).
 */
export class MoreThanPanelProvider extends SmPanelClient {
  readonly name: SmmProviderName = "morethanpanel";

  protected get baseUrl(): string {
    if (this.mode === "mock") {
      return process.env.MORETHANPANEL_MOCK_URL ?? "http://localhost:9105/api/v2";
    }
    return "https://morethanpanel.com/api/v2";
  }

  protected get apiKey(): string {
    const key = process.env.MORETHANPANEL_API_KEY ?? "";
    if (!key && this.mode !== "mock") {
      throw Object.assign(new Error("MORETHANPANEL_API_KEY is not set"), {
        type: "invalid_api_key",
      });
    }
    return key || "mock_key";
  }
}
