import { type SmmProviderName, getSmmProviderMode } from "./types";
import { SmPanelClient } from "./client";

/**
 * SMM-A (Primary): JustAnotherPanel (JAP).
 *
 * POST https://justanotherpanel.com/api/v2 (JAP_API_KEY, PROVIDER_MODE_JAP=mock|live_test|live).
 * Customer-facing label: "Option A — Standard". Provider name NEVER shown.
 *
 * TLS Security Rule: keep STRICT TLS verification. Do NOT copy JAP's PHP
 * sample settings (CURLOPT_SSL_VERIFYPEER = 0, CURLOPT_SSL_VERIFYHOST = 0,
 * or fake IE 5.01 User-Agent).
 *
 * Note: Regenerating an API key on the panel immediately invalidates the old key.
 */
export class JapProvider extends SmPanelClient {
  readonly name: SmmProviderName = "jap";

  protected get baseUrl(): string {
    if (this.mode === "mock") {
      return process.env.JAP_MOCK_URL ?? "http://localhost:9104/api/v2";
    }
    return "https://justanotherpanel.com/api/v2";
  }

  protected get apiKey(): string {
    const key = process.env.JAP_API_KEY ?? "";
    if (!key && this.mode !== "mock") {
      // 401: Invalid API key
      throw Object.assign(new Error("JAP_API_KEY is not set"), {
        type: "invalid_api_key",
      });
    }
    return key || "mock_key";
  }
}
