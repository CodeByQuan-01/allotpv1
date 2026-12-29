import type { Deposit, DepositDetail, Wallet } from "@/lib/api-client";

/**
 * Fallback data for endpoints that are not live yet.
 *
 * `lib/api-client.ts` fetches the real route first; when it answers 404
 * (route not deployed yet) it returns these values with `mocked: true` so
 * the UI can surface a subtle "demo data" note instead of an error.
 * Never import DB/server code here — this is browser-safe placeholder data.
 */

/** Wallet with zero balances (a user without a wallet yet). */
export const MOCK_WALLET: Wallet = {
  availableKobo: "0",
  heldKobo: "0",
};

/** No deposit history yet. */
export const MOCK_DEPOSITS: Deposit[] = [];

/**
 * Honest placeholder for `GET /api/deposits/:id` (success-page polling):
 * it never transitions to "succeeded" until the real status endpoint
 * ships, so the success page keeps showing its "waiting for confirmation"
 * note instead of pretending a payment cleared.
 */
export function mockDepositDetail(id: string): DepositDetail {
  return { id, status: "pending" };
}