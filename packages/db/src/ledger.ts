import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { eq, sql } from "drizzle-orm";
import { wallets, ledgerEntries } from "./schema";

type Db = NodePgDatabase<any>;

export const KOBO_SCALE = 10_000_000_000n; // 10^10, 1 kobo
export const MICRO_USD_SCALE = 1_000_000n; // 10^6, $1

export const divCeil = (a: bigint, b: bigint): bigint => (a + b - 1n) / b;
export const divFloor = (a: bigint, b: bigint): bigint => a / b;

export function landedCostKobo(
  costMicroUsd: bigint,
  effectiveFxMicroNgN: bigint,
): bigint {
  return divCeil(costMicroUsd * effectiveFxMicroNgN, KOBO_SCALE);
}

export function rawRetailKobo(
  landedCostKobo: bigint,
  flatFeeKobo: bigint,
  markupBps: bigint,
): bigint {
  return landedCostKobo + flatFeeKobo + divCeil(landedCostKobo * markupBps, 10000n);
}

export function retailKobo(
  rawRetailKobo: bigint,
  roundingStepKobo: bigint,
): bigint {
  return divCeil(rawRetailKobo, roundingStepKobo) * roundingStepKobo;
}

/**
 * 83% cost guard: guarantees >= 17% gross margin pre-fee and >= 15.5% net
 * margin after AllOTP absorbs the 1.5% Bachs bank-transfer/OPay fee.
 */
export function costGuardOk(
  landedCostKobo: bigint,
  chargedKobo: bigint,
): boolean {
  return landedCostKobo <= divFloor(chargedKobo * 83n, 100n);
}

/**
 * Ledger entry types (append-only — never UPDATE/DELETE, fix with reversing entry).
 */
export type LedgerType =
  | "deposit"
  | "hold"
  | "capture"
  | "release"
  | "refund"
  | "adjustment";

export const LEDGER_TYPES: LedgerType[] = [
  "deposit",
  "hold",
  "capture",
  "release",
  "refund",
  "adjustment",
];

/**
 * Guaranteed auto-refund reason codes.
 */
export type RefundReason =
  | "no_sms_received"
  | "otp_expired"
  | "user_canceled"
  | "provider_error"
  | "out_of_stock"
  | "price_guard_exceeded"
  | "smm_canceled"
  | "smm_partial"
  | "admin_manual_refund";

export const REFUND_REASONS: RefundReason[] = [
  "no_sms_received",
  "otp_expired",
  "user_canceled",
  "provider_error",
  "out_of_stock",
  "price_guard_exceeded",
  "smm_canceled",
  "smm_partial",
  "admin_manual_refund",
];

/**
 * Debit a wallet within a single Postgres transaction with a row lock
 * (SELECT ... FOR UPDATE) so concurrent clicks cannot double-spend.
 *
 * Returns the wallet row after the debit, or null if insufficient funds.
 */
export async function debitWalletLocked(
  db: Db,
  walletId: string,
  amountKobo: bigint,
): Promise<{ availableKobo: bigint; heldKobo: bigint } | null> {
  // The SELECT ... FOR UPDATE row lock is only held for the duration of a
  // TRANSACTION. Without this wrapper the lock is released the instant the
  // SELECT finishes (auto-commit), so two concurrent debits can both read the
  // same balance and both debit — a double-spend. Wrapping the whole
  // read-modify-write in one transaction serializes concurrent clicks, exactly
  // as AGENTS.md §1 requires.
  return db.transaction(async (tx) => {
    const [wallet] = await tx
      .select()
      .from(wallets)
      .where(eq(wallets.id, walletId))
      .for("update");

    if (!wallet) {
      return null;
    }

    const available = wallet.availableKobo as bigint;
    if (available < amountKobo) {
      return null;
    }

    await tx
      .update(wallets)
      .set({
        availableKobo: available - amountKobo,
        updatedAt: new Date(),
      })
      .where(eq(wallets.id, walletId));

    return {
      availableKobo: available - amountKobo,
      heldKobo: wallet.heldKobo as bigint,
    };
  });
}

/**
 * Append a ledger entry. Never UPDATE/DELETE existing entries — fix mistakes
 * with a reversing entry.
 */
export async function appendLedgerEntry(
  db: Db,
  input: {
    walletId: string;
    type: LedgerType;
    amountKobo: bigint;
    reasonCode?: RefundReason;
    referenceId?: string;
    referenceType?: string;
  },
) {
  return db.insert(ledgerEntries).values({
    walletId: input.walletId,
    type: input.type,
    amountKobo: input.amountKobo,
    reasonCode: input.reasonCode ?? null,
    referenceId: input.referenceId ?? null,
    referenceType: input.referenceType ?? null,
  });
}

/**
 * Verify a wallet's available_kobo + held_kobo equals the signed sum of its
 * ledger_entries. Nightly invariant check.
 */
export async function verifyWalletInvariant(
  db: Db,
  walletId: string,
): Promise<{ ok: boolean; availableKobo: bigint; heldKobo: bigint; ledgerSum: bigint }> {
  const [wallet] = await db
    .select()
    .from(wallets)
    .where(eq(wallets.id, walletId));

  const [sum] = await db
    .select({
      ledgerSum: sql<bigint>`COALESCE(SUM(amount_kobo), 0)`,
    })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.walletId, walletId));

  const availableKobo = (wallet?.availableKobo as bigint) ?? 0n;
  const heldKobo = (wallet?.heldKobo as bigint) ?? 0n;
  const ledgerSum = sum?.ledgerSum ?? 0n;

  return {
    ok: availableKobo + heldKobo === ledgerSum,
    availableKobo,
    heldKobo,
    ledgerSum,
  };
}
