import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { and, eq, sql } from "drizzle-orm";
import { wallets, ledgerEntries, orders } from "./schema";
import { db } from "./db";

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
 * Guarded order refund (H-2): atomically transition a PENDING order to a
 * terminal refund status and release its hold, in one transaction.
 *
 * Race lock: only 'pending'/'canceling' orders are refundable — a concurrent
 * "code arrived" transition wins and this returns false. Webhook routes MUST
 * use this instead of flipping status alone: a status-only refund strands the
 * hold in `held` forever (same money-leak class as the H-1 SQL crash).
 *
 * Returns true if the refund was applied.
 */
export async function refundOrderHold(opts: {
  orderId: string;
  userId: string;
  amountKobo: bigint;
  reasonCode: string;
  /** Terminal status to set. Defaults to "refunded"; pass "cancelled" for
   *  provider-side rejections (status 8 in the SMS-Activate mapping). */
  newStatus?: "refunded" | "cancelled";
}): Promise<boolean> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(orders)
      .set({
        status: opts.newStatus ?? "refunded",
        reasonCode: opts.reasonCode,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(orders.id, opts.orderId),
          sql`${orders.status} IN ('pending', 'canceling')`,
        ),
      )
      .returning({ id: orders.id });

    if (updated.length === 0) return false; // race: order already terminal

    const [wallet] = await tx
      .select()
      .from(wallets)
      .where(eq(wallets.userId, opts.userId))
      .for("update");

    if (!wallet) {
      // P1-2: throw, never return — a resolved callback COMMITS in drizzle;
      // returning here would mark the order refunded without releasing the
      // hold or writing the ledger entry (money stuck in `held`).
      throw new Error(`[refundOrderHold] No wallet for user ${opts.userId}`);
    }

    // Typed-JS math via .set() — raw sql`${bigintValue}` sends untyped params
    // (PG 42725 "operator is not unique"). Wallet is row-locked FOR UPDATE.
    const held = wallet.heldKobo as bigint;
    const available = wallet.availableKobo as bigint;
    await tx
      .update(wallets)
      .set({
        heldKobo: held > opts.amountKobo ? held - opts.amountKobo : 0n,
        availableKobo: available + opts.amountKobo,
        updatedAt: new Date(),
      })
      .where(eq(wallets.id, wallet.id));

    await appendLedgerEntry(tx, {
      walletId: wallet.id,
      type: "release",
      amountKobo: opts.amountKobo,
      reasonCode: opts.reasonCode as any,
      referenceId: opts.orderId,
      referenceType: "order",
    });

    return true;
  });
}

/**
 * Capture an OTP order's hold on delivery (P0-2, backend perf audit).
 *
 * The OTP mirror of the SMM capture flow: when a code is delivered, move
 * `amountKobo` out of `held_kobo` (it becomes revenue — `available_kobo` is
 * NOT credited back) and write the `capture` ledger entry, in ONE transaction
 * whose atomic status transition is the race lock. Whoever lands
 * `pending|canceling → received` first wins: a concurrent refund sees zero
 * claimed rows and backs off (and vice versa — a received order is never
 * refunded).
 *
 * Before this, no OTP path ever moved held_kobo or wrote a capture entry:
 * held_kobo grew forever and solvency's OTP revenue was permanently 0.
 *
 * @returns true when this call performed the transition + capture.
 */
export async function captureOrderHold(opts: {
  orderId: string;
  userId: string;
  amountKobo: bigint;
  /** Delivered OTP code (stored on the order when provided). */
  otpCode?: string | null;
}): Promise<boolean> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(orders)
      .set({
        status: "received",
        ...(opts.otpCode !== undefined ? { otpCode: opts.otpCode } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(orders.id, opts.orderId),
          sql`${orders.status} IN ('pending', 'canceling')`,
        ),
      )
      .returning({ id: orders.id });

    if (updated.length === 0) return false; // race: order already terminal/refunded

    const [wallet] = await tx
      .select()
      .from(wallets)
      .where(eq(wallets.userId, opts.userId))
      .for("update");

    if (!wallet) {
      // P1-2 (mistake-hunt): THROW, never return — drizzle commits whenever
      // the callback RESOLVES, so returning here would commit the
      // pending→received transition WITHOUT the capture (hold stranded,
      // solvency counting revenue the ledger never recorded). Throw rolls
      // the transaction back; the caller retries next tick.
      throw new Error(`[captureOrderHold] No wallet for user ${opts.userId}`);
    }

    // Typed-JS math via .set() (PG 42725 lesson) — wallet row-locked above.
    // Capture consumes the hold; available_kobo is untouched.
    const held = wallet.heldKobo as bigint;
    await tx
      .update(wallets)
      .set({
        heldKobo: held > opts.amountKobo ? held - opts.amountKobo : 0n,
        updatedAt: new Date(),
      })
      .where(eq(wallets.id, wallet.id));

    await appendLedgerEntry(tx, {
      walletId: wallet.id,
      type: "capture",
      amountKobo: opts.amountKobo,
      referenceId: opts.orderId,
      referenceType: "order",
    });

    return true;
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
      // P2-2/P1-1: invariant matched to the ACTUAL entry convention.
      // hold / release / smm+otp refund entries are net-zero transfers
      // (available↔held moves). The total changes only via:
      //   + deposits, adjustments, and RENTAL refunds (refundActiveRental
      //     credits an already-captured rental → available += amount, a real
      //     increase; distinguished by reference_type='rental')
      //   − captures (held → revenue).
      // The old formula compared against SUM(all entries) — false after any
      // hold; a naive deposit−capture formula is false after any rental
      // refund (proven against live data by the mistake-hunt review).
      ledgerSum: sql<bigint>`
        COALESCE(SUM(amount_kobo) FILTER (
          WHERE type IN ('deposit', 'adjustment')
             OR (type = 'refund' AND reference_type = 'rental')
        ), 0)
        - COALESCE(SUM(amount_kobo) FILTER (WHERE type = 'capture'), 0)
      `,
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
