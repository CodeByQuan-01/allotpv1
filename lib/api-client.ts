import { MOCK_DEPOSITS, MOCK_WALLET, mockDepositDetail } from "@/lib/mocks";

/**
 * Typed browser client for AllOTP's customer APIs.
 *
 * Money rule: amounts are integer kobo serialized as strings (bigint) —
 * never floats. Endpoints that are not deployed yet answer 404; those calls
 * fall back to `lib/mocks.ts` values with `mocked: true` so pages can show a
 * subtle note instead of an error. Any other non-2xx throws an ApiError
 * carrying the HTTP status and parsed JSON body.
 */

export type DepositStatus =
  | "pending"
  | "succeeded"
  | "failed"
  | "expired"
  | "underpaid";

export type Wallet = {
  /** Spendable balance, integer kobo (string). */
  availableKobo: string;
  /** Balance held by in-flight orders, integer kobo (string). */
  heldKobo: string;
};

export type Deposit = {
  id: string;
  amountKobo: string;
  status: DepositStatus;
  /** Present once the gateway fee is known. */
  gatewayFeeKobo?: string | null;
  paymentMethodType?: string | null;
  /** ISO 8601 timestamp. */
  createdAt: string;
};

/** Shape of `GET /api/deposits/:id` used by the success-page poller. */
export type DepositDetail = {
  id: string;
  status: DepositStatus;
  amountKobo?: string;
  gatewayFeeKobo?: string | null;
  createdAt?: string;
};

export type CreateDepositResult = {
  depositId: string;
  /** Bachs hosted checkout — send the browser here. */
  checkoutUrl: string;
  expiresAt: string;
};

/** `data` plus a flag when the value came from the mock fallback. */
export type Result<T> = { data: T; mocked: boolean };

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown) {
    const serverMessage =
      body && typeof body === "object" && "error" in body
        ? (body as { error: unknown }).error
        : null;
    super(
      typeof serverMessage === "string" && serverMessage.length > 0
        ? serverMessage
        : `Request failed with status ${status}`,
    );
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

/** Extract the server-provided `error` string, or a fallback. */
export function serverErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    const body = err.body as { error?: unknown } | null;
    if (body && typeof body.error === "string" && body.error.length > 0) {
      return body.error;
    }
  }
  return fallback;
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { Accept: "application/json" } });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, body);
  }
  return body as T;
}

function isNotFound(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404;
}

/**
 * GET /api/wallet — authenticated user's balance.
 * 404 (route not deployed) → zero-balance mock with mocked: true.
 * Throws ApiError on 401/5xx/etc. so callers can decide how to surface it.
 */
export async function fetchWallet(): Promise<Result<Wallet>> {
  try {
    const data = await getJson<Wallet>("/api/wallet");
    return { data, mocked: false };
  } catch (err) {
    if (isNotFound(err)) {
      return { data: MOCK_WALLET, mocked: true };
    }
    throw err;
  }
}

/**
 * GET /api/deposits — deposit history, newest first.
 * 404 → empty-array mock with mocked: true.
 */
export async function fetchDeposits(): Promise<Result<Deposit[]>> {
  try {
    const body = await getJson<{ deposits?: Deposit[] }>("/api/deposits");
    return {
      data: Array.isArray(body.deposits) ? body.deposits : [],
      mocked: false,
    };
  } catch (err) {
    if (isNotFound(err)) {
      return { data: MOCK_DEPOSITS, mocked: true };
    }
    throw err;
  }
}

/**
 * GET /api/deposits/:id — single deposit status (success-page polling).
 *
 * The per-id route is not deployed yet (BACKEND-ISSUES #3), so on 404 fall
 * back to the live list endpoint `GET /api/deposits` and resolve the row by
 * id — status flips to `succeeded` as soon as the webhook credits. If the
 * list is also unavailable (or the reference isn't a deposit id), return the
 * honest never-succeeds "pending" mock flagged as mocked.
 */
export async function fetchDeposit(id: string): Promise<Result<DepositDetail>> {
  try {
    const data = await getJson<DepositDetail>(
      `/api/deposits/${encodeURIComponent(id)}`,
    );
    return { data, mocked: false };
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }

  try {
    const { data: deposits, mocked } = await fetchDeposits();
    const match = deposits.find((d) => d.id === id);
    if (match) {
      return {
        data: {
          id: match.id,
          status: match.status,
          amountKobo: match.amountKobo,
          gatewayFeeKobo: match.gatewayFeeKobo ?? null,
          createdAt: match.createdAt,
        },
        mocked: false,
      };
    }
    return { data: mockDepositDetail(id), mocked };
  } catch (err) {
    if (isNotFound(err)) {
      return { data: mockDepositDetail(id), mocked: true };
    }
    throw err;
  }
}

/**
 * POST /api/deposits/create — start a deposit.
 * Caller handles ApiError statuses: 401 → /sign-in?callbackURL=/deposit,
 * 403 → unverified-email message, 400 → inline field error, else generic.
 */
export async function createDeposit(amountKobo: bigint): Promise<CreateDepositResult> {
  const res = await fetch("/api/deposits/create", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ amountKobo: amountKobo.toString() }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, body);
  }
  return body as CreateDepositResult;
}