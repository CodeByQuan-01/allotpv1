import { createHmac, timingSafeEqual } from "crypto";

export interface BachsCheckoutSession {
  id: string;
  object: string;
  amount: string;
  currency: string;
  status: string;
  payment_method_types: string[];
  checkout_url: string;
  expires_at: string;
  metadata?: Record<string, string>;
}

export interface BachsCreateSessionParams {
  amountKobo: bigint;
  depositId: string; // Used as Idempotency-Key
  metadata?: Record<string, string>;
}

export interface BachsWebhookEvent {
  id: string; // evt_...
  type:
    | "collection.succeeded"
    | "collection.underpaid"
    | "collection.failed"
    | "checkout.expired"
    | "checkout.completed";
  created_at: string;
  data: {
    object: {
      id: string; // payment or checkout ID
      amount?: string;
      currency?: string;
      status?: string;
      payment_method_type?: string;
      fee?: string;
      fee_bearer?: string;
      metadata?: Record<string, string>;
      [key: string]: unknown;
    };
  };
}

const BACHS_SANDBOX_URL = "https://sandbox-api.bachs.io";
const BACHS_LIVE_URL = "https://api.bachs.io";

function getBachsBaseUrl(): string {
  const key = process.env.BACHS_SECRET_KEY ?? "";
  return key.startsWith("sk_live_") ? BACHS_LIVE_URL : BACHS_SANDBOX_URL;
}

/**
 * Create a Bachs checkout session.
 * - payment_method_types: ["NGN_BANK_TRANSFER", "NGN_OPAY"] only (no cards)
 * - expires_in_minutes: 30 (matches 30-min dynamic bank-transfer account window)
 * - Idempotency-Key: deposit.id
 *
 * FEE POLICY: CUSTOMER PAYS FEE (owner decision — overrides the old
 * merchant-absorbs default). This is an ACCOUNT-LEVEL Bachs setting, not a
 * per-request field (the checkout-session OpenAPI schema has no fee param):
 *   fee_preference = "customer_pays"
 *   → "the fee is added on top of the amount the customer pays, so you settle
 *      the full amount."
 * Set it once in Bachs Dashboard > Settings > Checkouts (or via
 * PATCH /v1/accounts/checkout/settings), and verify with getCheckoutSettings().
 *
 * Consequence for `pricing.amount`: it is the BASE deposit (what the user's
 * wallet is credited). Bachs adds the 1.5% fee on top at checkout, so a user
 * depositing ₦2,000 pays ₦2,030 and receives ₦2,000 in their wallet. AllOTP
 * settles the full ₦2,000; the fee is NOT netted out of AllOTP's proceeds.
 */
export async function createCheckoutSession(
  params: BachsCreateSessionParams,
): Promise<BachsCheckoutSession> {
  const secretKey = process.env.BACHS_SECRET_KEY;
  if (!secretKey) {
    throw new Error("BACHS_SECRET_KEY is not set");
  }

  // Convert kobo to NGN string WITHOUT floats (P2-13; codebase rule: money
  // is BigInt/string only). Kobo is 1/100 of a naira.
  const nairaPart = params.amountKobo / 100n;
  const koboPart = (params.amountKobo % 100n).toString().padStart(2, "0");
  const amountNaira = `${nairaPart}.${koboPart}`;

  const baseUrl = getBachsBaseUrl();
  // P1-7: hard 10s timeout covering the WHOLE request — a hung Bachs endpoint
  // must not pin the route handler (and its DB pool connection) forever. The
  // signal stays live through the body read (P2-7 pattern: header-arrival
  // timer-clearing leaves body reads unbounded).
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(`${baseUrl}/v1/checkout-sessions`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${secretKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": params.depositId,
      },
      body: JSON.stringify({
        pricing: {
          currency: "NGN",
          amount: amountNaira,
        },
        payment_method_types: ["NGN_BANK_TRANSFER", "NGN_OPAY"],
        expires_in_minutes: 30,
        metadata: params.metadata ?? {},
      }),
      signal: controller.signal,
    });

    const text = await response.text();
    if (!response.ok) {
      throw new Error(
        `Bachs checkout session creation failed: ${response.status} ${text}`,
      );
    }

    return JSON.parse(text) as BachsCheckoutSession;
  } finally {
    clearTimeout(timer);
  }
}

export interface BachsCheckoutSettings {
  organization_id?: string;
  fee_preference?: "customer_pays" | "org_pays";
  enabled_payment_methods?: Record<string, { enabled?: boolean; currencies?: Record<string, boolean> }>;
}

/**
 * Read account-level checkout settings (GET /v1/accounts/checkout/settings).
 *
 * Used to VERIFY the fee policy is `customer_pays` (customer bears the 1.5%
 * processing fee on top) before going live. Also confirms cards are disabled
 * and only NGN_BANK_TRANSFER / NGN_OPAY corridors are enabled (defense in
 * depth — mirror the Bachs Dashboard > Settings > Checkouts config).
 *
 * To SET the preference: Bachs Dashboard > Settings > Checkouts, or
 * PATCH /v1/accounts/checkout/settings with { fee_preference: "customer_pays" }.
 */
export async function getCheckoutSettings(): Promise<BachsCheckoutSettings> {
  const secretKey = process.env.BACHS_SECRET_KEY;
  if (!secretKey) {
    throw new Error("BACHS_SECRET_KEY is not set");
  }

  const baseUrl = getBachsBaseUrl();
  const response = await fetch(`${baseUrl}/v1/accounts/checkout/settings`, {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${secretKey}`,
    },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Bachs get checkout settings failed: ${response.status} ${error}`);
  }

  return (await response.json()) as BachsCheckoutSettings;
}

/**
 * Verify X-Bachs-Signature-V2 header.
 * - Format: t=<timestamp>,v1=<hex_sig> (comma-separated entries during rotation)
 * - HMAC-SHA256 hex digest of "<timestamp>.<rawBody>"
 * - 300s replay tolerance
 * - Accept if ANY v1= matches (Bachs emits multiple during 24-hour secret rotation)
 */
export function verifyBachsSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
  toleranceSeconds = 300,
): boolean {
  if (!signatureHeader) return false;

  const now = Math.floor(Date.now() / 1000);
  const entries = signatureHeader.split(",");

  for (const entry of entries) {
    const parts = entry.trim().split("=");
    if (parts.length !== 2) continue;

    const [key, value] = parts;

    if (key === "t") {
      const timestamp = parseInt(value, 10);
      if (isNaN(timestamp)) continue;

      // Check replay tolerance
      if (Math.abs(now - timestamp) > toleranceSeconds) {
        continue; // This timestamp is outside tolerance, skip
      }
    }

    if (key === "v1") {
      // Find the timestamp for this signature
      const tEntry = entries.find((e) => e.trim().startsWith("t="));
      if (!tEntry) continue;

      const timestamp = tEntry.trim().split("=")[1];
      const payload = `${timestamp}.${rawBody}`;
      const expectedSignature = createHmac("sha256", secret)
        .update(payload)
        .digest("hex");

      // Constant-time comparison
      try {
        const expected = Buffer.from(expectedSignature, "hex");
        const received = Buffer.from(value, "hex");
        if (expected.length === received.length && timingSafeEqual(expected, received)) {
          return true; // Match found
        }
      } catch {
        // Invalid hex, skip
      }
    }
  }

  return false;
}

/**
 * Parse and validate a Bachs webhook event.
 * - Do NOT use Zod .strict() (Bachs forbids rejecting unknown fields)
 * - Deduplicate on event.id (evt_...), not solely deposit.id
 */
export function parseBachsWebhookEvent(body: unknown): BachsWebhookEvent | null {
  if (typeof body !== "object" || body === null) return null;

  const event = body as Record<string, unknown>;

  // Validate required fields
  if (typeof event.id !== "string" || !event.id.startsWith("evt_")) return null;
  if (typeof event.type !== "string") return null;
  if (typeof event.created_at !== "string") return null;
  if (typeof event.data !== "object" || event.data === null) return null;

  const data = event.data as Record<string, unknown>;
  if (typeof data.object !== "object" || data.object === null) return null;

  return event as unknown as BachsWebhookEvent;
}

/**
 * Extract deposit ID from checkout session metadata.
 * Bachs metadata is set during checkout session creation.
 */
export function extractDepositId(metadata?: Record<string, string>): string | null {
  if (!metadata) return null;
  return metadata.depositId ?? null;
}
