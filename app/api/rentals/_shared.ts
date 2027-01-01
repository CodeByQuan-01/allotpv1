import {
  db,
  schema,
  appendLedgerEntry,
  type ResolvedPricing,
} from "@allotp/db";
import { eq, and, sql } from "drizzle-orm";
import {
  SmspoolRentalProvider,
  ProviderError,
  extractOtpCode,
  type RentalCatalogRow,
} from "@allotp/providers";

/**
 * Shared rental domain helpers (Phase 4b).
 *
 * Imported by BOTH the /api/rentals routes and the poll-rentals worker, so
 * this module must only import from @allotp/db and @allotp/providers — never
 * from next/server or @/lib (the worker bundles it with esbuild).
 *
 * Ledger conventions (identical to orders/SMM — see apps/worker/poll-smorders):
 * - hold:      available → held          (ledger "hold",     positive amount)
 * - capture:   held → revenue            (ledger "capture",  positive amount)
 * - release:   held → available          (ledger "release",  positive amount)
 * - refund:    available += amount       (ledger "refund",   positive amount)
 *
 * Every wallet read-modify-write runs inside a transaction with the wallet
 * row locked FOR UPDATE, paired with an atomic status transition on the
 * rental row so concurrent cancel/SMS/worker paths can never double-credit.
 */

/** 1 cent = 10_000 micro-USD (1 USD = 1_000_000 micro-USD). */
export const CENT_TO_MICRO_USD = 10_000n;

/**
 * Pricing tier selection (docs/06 §rental rules):
 * - premium: extendable products (type === 1), 7–30+ day durations,
 *   high-demand single-service rentals.
 * - standard: non-extendable (type === 0), short (1–3 day) durations.
 *
 * Deterministic + documented so the frontend can preview identical prices.
 */
export function rentalTierFor(
  productType: number,
  days: number,
): "standard" | "premium" {
  return productType === 1 || days >= 7 ? "premium" : "standard";
}

// ---------------------------------------------------------------------------
// Catalog (short-lived in-process cache; SMSPool-only launch)
// ---------------------------------------------------------------------------

export const rentalProvider = new SmspoolRentalProvider();

let catalogCache: { at: number; rows: RentalCatalogRow[] } | null = null;
const CATALOG_TTL_MS = 60_000;

/**
 * Rental catalog across BOTH product types (0 = non-extendable,
 * 1 = extendable), merged by product id. 60s TTL keeps catalog/pricing
 * reads cheap without serving badly stale prices.
 */
export async function getRentalCatalogCached(): Promise<RentalCatalogRow[]> {
  if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) {
    return catalogCache.rows;
  }
  const [nonExtendable, extendable] = await Promise.all([
    rentalProvider.getRentalCatalog(0),
    rentalProvider.getRentalCatalog(1),
  ]);
  const byId = new Map<string, RentalCatalogRow>();
  for (const row of [...nonExtendable, ...extendable]) {
    if (!byId.has(row.id)) byId.set(row.id, row);
  }
  const rows = [...byId.values()];
  catalogCache = { at: Date.now(), rows };
  return rows;
}

export async function findRentalProduct(
  productId: string,
): Promise<RentalCatalogRow | null> {
  const rows = await getRentalCatalogCached();
  return rows.find((r) => r.id === productId) ?? null;
}

/** Test/ops hook: drop the catalog cache. */
export function invalidateRentalCatalogCache(): void {
  catalogCache = null;
}

// ---------------------------------------------------------------------------
// Serialization (ANONYMIZED — docs §1)
// ---------------------------------------------------------------------------

/**
 * Customer-facing rental shape. NEVER includes: upstream provider,
 * rental_code (upstream_order_id), landed cost, FX/markup internals, or
 * catalog tag/pool. Money is integer-kobo strings everywhere.
 */
export function serializeRental(r: typeof schema.rentals.$inferSelect) {
  const charged = r.chargedKobo as bigint;
  const extCharged = r.extensionChargedKobo as bigint;
  return {
    id: r.id,
    status: r.status,
    serviceName: r.serviceName,
    phoneNumber: r.phoneNumber,
    days: r.days,
    extendedDays: r.extendedDays,
    expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null,
    // Total the customer has paid for this rental (purchase + extensions).
    chargedKobo: (charged + extCharged).toString(),
    purchaseChargedKobo: charged.toString(),
    extensionChargedKobo: extCharged.toString(),
    refundedKobo:
      r.refundedKobo != null ? (r.refundedKobo as bigint).toString() : null,
    reasonCode: r.reasonCode,
    needsReconcile: r.needsReconcile,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Ledger primitives (each one transaction, wallet row FOR UPDATE)
// ---------------------------------------------------------------------------

function isUniqueViolation(e: unknown): boolean {
  return (
    typeof e === "object" &&
    e !== null &&
    (e as { code?: string }).code === "23505"
  );
}

/** Errors that mean "the rental was definitely NOT provisioned" — safe to release. */
const PRE_ACTIVATION_FAILURES: ReadonlySet<string> = new Set([
  "OUT_OF_STOCK",
  "PRICE_NOT_FOUND",
  "INVALID_PARAMETER",
  "MISSING_PARAMETER",
  "INVALID_POOL",
  "INVALID_KEY",
  "API_KEY_SCOPE",
  "BALANCE_ERROR",
]);

export function isPreActivationFailure(e: unknown): boolean {
  return e instanceof ProviderError && PRE_ACTIVATION_FAILURES.has(e.type);
}

/** Errors that mean "may have been provisioned upstream" — needs_reconcile. */
export function isUncertainFailure(e: unknown): boolean {
  return (
    e instanceof ProviderError &&
    (e.type === "timeout" ||
      e.type === "network_error" ||
      e.type === "server_error" ||
      e.type === "IDEMPOTENCY_IN_PROGRESS" ||
      e.type === "RATE_LIMITED" ||
      e.type === "unknown")
  );
}

export interface CreateRentalWithHoldResult {
  rentalId: string;
  /** True when this idempotency key already created the rental (replay). */
  replay: boolean;
}

/**
 * Place the purchase hold + insert the rental row (status pending) in ONE
 * transaction with the wallet row locked. On idempotency-key collision the
 * transaction rolls back (no hold leaks) and the caller replays the existing
 * rental.
 */
export async function createRentalWithHold(opts: {
  userId: string;
  product: RentalCatalogRow;
  days: number;
  serviceId: string | null;
  serviceName: string | null;
  costMinor: number; // integer USD cents
  pricing: ResolvedPricing;
  idempotencyKey: string | null;
}): Promise<CreateRentalWithHoldResult> {
  const { product, pricing } = opts;
  try {
    const rentalId = await db.transaction(async (tx) => {
      const [wallet] = await tx
        .select()
        .from(schema.wallets)
        .where(eq(schema.wallets.userId, opts.userId))
        .for("update");

      if (!wallet) {
        throw new ProviderError("unknown", "Wallet not found", 404);
      }

      const available = wallet.availableKobo as bigint;
      if (available < pricing.chargedKobo) {
        throw new ProviderError("BALANCE_ERROR", "Insufficient wallet balance", 402);
      }

      // Debit available → held (the hold)
      await tx
        .update(schema.wallets)
        .set({
          availableKobo: available - pricing.chargedKobo,
          heldKobo: (wallet.heldKobo as bigint) + pricing.chargedKobo,
          updatedAt: new Date(),
        })
        .where(eq(schema.wallets.id, wallet.id));

      await appendLedgerEntry(tx, {
        walletId: wallet.id,
        type: "hold",
        amountKobo: pricing.chargedKobo,
        referenceType: "rental",
      });

      const [rental] = await tx
        .insert(schema.rentals)
        .values({
          userId: opts.userId,
          status: "pending",
          upstreamProvider: "smspool",
          productId: product.id,
          productType: product.type,
          serviceId: opts.serviceId,
          serviceName: opts.serviceName,
          days: opts.days,
          upstreamCurrency: pricing.upstreamCurrency,
          upstreamCostMinor: BigInt(opts.costMinor),
          fxRateMicroNgN: pricing.fxRateMicroNgN,
          spreadBps: pricing.spreadBps,
          pricingTier: pricing.pricingTier,
          pricingRuleId: pricing.pricingRuleId,
          flatFeeKobo: pricing.flatFeeKobo,
          markupBps: pricing.markupBps,
          landedCostKobo: pricing.landedCostKobo,
          chargedKobo: pricing.chargedKobo,
          // Per-product refund metadata (MANDATORY — docs/05)
          isRefundable: product.isRefundable,
          refundWithinHours: product.refundWithinHours,
          refundMinDays: product.refundMinDays,
          idempotencyKey: opts.idempotencyKey,
        })
        .returning({ id: schema.rentals.id });

      return rental.id;
    });
    return { rentalId, replay: false };
  } catch (e) {
    // Idempotency race: a concurrent request with the same key won — replay.
    if (isUniqueViolation(e) && opts.idempotencyKey) {
      const [existing] = await db
        .select({ id: schema.rentals.id })
        .from(schema.rentals)
        .where(
          and(
            eq(schema.rentals.userId, opts.userId),
            eq(schema.rentals.idempotencyKey, opts.idempotencyKey),
          ),
        )
        .limit(1);
      if (existing) return { rentalId: existing.id, replay: true };
    }
    throw e;
  }
}

/**
 * Finalize a provisioned purchase: atomic pending→active transition +
 * capture (held → revenue). Returns "race" when the row was no longer
 * pending/needs_reconcile (a concurrent path already finalized it) — the
 * wallet is then left untouched, so captures can never double-run.
 */
export async function finalizeRentalPurchase(opts: {
  rentalId: string;
  rentalCode: string;
  phoneNumber: string;
  expiresAt: Date;
  chargedKobo: bigint;
}): Promise<"captured" | "race"> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(schema.rentals)
      .set({
        status: "active",
        upstreamOrderId: opts.rentalCode,
        phoneNumber: opts.phoneNumber,
        expiresAt: opts.expiresAt,
        needsReconcile: false,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.rentals.id, opts.rentalId),
          sql`${schema.rentals.status} IN ('pending', 'needs_reconcile')`,
        ),
      )
      .returning({ id: schema.rentals.id, userId: schema.rentals.userId });

    if (updated.length === 0) return "race";

    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.userId, updated[0].userId))
      .for("update");

    if (!wallet) {
      // P1-2 (mistake-hunt): THROW — drizzle COMMITS whenever the callback
      // resolves, so returning here would commit the status transition
      // WITHOUT the capture/release or ledger entry (stranded hold +
      // solvency gap). Throw rolls the whole transaction back; retry.
      throw new Error(`[rentals] No wallet for rental ${opts.rentalId}`);
    }

    // held → captured (money leaves the wallet as revenue). Typed-JS math
    // via .set() — raw sql`${bigintValue}` sends untyped params (PG 42725).
    const held = wallet.heldKobo as bigint;
    await tx
      .update(schema.wallets)
      .set({
        heldKobo: held > opts.chargedKobo ? held - opts.chargedKobo : 0n,
        updatedAt: new Date(),
      })
      .where(eq(schema.wallets.id, wallet.id));

    await appendLedgerEntry(tx, {
      walletId: wallet.id,
      type: "capture",
      amountKobo: opts.chargedKobo,
      referenceId: opts.rentalId,
      referenceType: "rental",
    });

    return "captured";
  });
}

/**
 * Pre-activation failure: release the hold (held → available) and mark the
 * rental cancelled with the failure reason. Atomic guard prevents a release
 * racing a concurrent finalize (capture wins → no release).
 */
export async function releaseRentalPurchase(opts: {
  rentalId: string;
  chargedKobo: bigint;
  reasonCode: string;
}): Promise<void> {
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(schema.rentals)
      .set({
        status: "cancelled",
        reasonCode: opts.reasonCode,
        refundedKobo: opts.chargedKobo, // hold returned in full
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.rentals.id, opts.rentalId),
          sql`${schema.rentals.status} IN ('pending', 'needs_reconcile')`,
        ),
      )
      .returning({ id: schema.rentals.id, userId: schema.rentals.userId });

    if (updated.length === 0) return; // race: another path finalized/refunded

    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.userId, updated[0].userId))
      .for("update");

    if (!wallet) {
      // P1-2: throw, never return — a resolved callback COMMITS in drizzle;
      // returning here would mark the rental refunded without releasing the
      // hold or writing the ledger entry.
      throw new Error(`[rentals] No wallet for rental ${opts.rentalId}`);
    }

    const held = wallet.heldKobo as bigint;
    const available = wallet.availableKobo as bigint;
    await tx
      .update(schema.wallets)
      .set({
        heldKobo: held > opts.chargedKobo ? held - opts.chargedKobo : 0n,
        availableKobo: available + opts.chargedKobo,
        updatedAt: new Date(),
      })
      .where(eq(schema.wallets.id, wallet.id));

    await appendLedgerEntry(tx, {
      walletId: wallet.id,
      type: "release",
      amountKobo: opts.chargedKobo,
      reasonCode: opts.reasonCode as any,
      referenceId: opts.rentalId,
      referenceType: "rental",
    });
  });
}

/**
 * Flag a rental needs_reconcile WITHOUT moving money (upstream state
 * uncertain: purchase timeout, extension timeout, auto-extend surprise,
 * unconfirmed cancel refund). The status stays as-is so active rentals keep
 * polling messages; the flag surfaces on customer + Overwatch views.
 *
 * @param reasonCode optional marker ("extend_timeout" | "cancel_timeout")
 *   the poll-rentals worker uses to pick the right reconciliation path.
 */
export async function markRentalNeedsReconcile(
  rentalId: string,
  reasonCode?: string,
): Promise<void> {
  await db
    .update(schema.rentals)
    .set({
      needsReconcile: true,
      ...(reasonCode !== undefined ? { reasonCode } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.rentals.id, rentalId));
}

/**
 * user_canceled refund for an ACTIVE rental (money already captured):
 * atomic active→refunded transition, then available += amount + ledger
 * "refund". Returns false when the race lock blocked it (concurrent
 * cancel/webhook/worker already moved the row) — callers must treat that as
 * "already refunded/cancelled", NEVER credit twice.
 */
export async function refundActiveRental(opts: {
  rentalId: string;
  amountKobo: bigint;
  reasonCode: string;
}): Promise<boolean> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(schema.rentals)
      .set({
        status: "refunded",
        reasonCode: opts.reasonCode,
        refundedKobo: opts.amountKobo,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.rentals.id, opts.rentalId),
          eq(schema.rentals.status, "active"),
        ),
      )
      .returning({ id: schema.rentals.id, userId: schema.rentals.userId });

    if (updated.length === 0) return false;

    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.userId, updated[0].userId))
      .for("update");

    if (!wallet) {
      // P1-2: throw, never return false — returning would COMMIT the rental
      // status flip to 'refunded' without crediting available_kobo (the
      // caller treats false as "already refunded" → money silently lost).
      throw new Error(`[rentals] No wallet for rental ${opts.rentalId}`);
    }

    const available = wallet.availableKobo as bigint;
    await tx
      .update(schema.wallets)
      .set({
        availableKobo: available + opts.amountKobo,
        updatedAt: new Date(),
      })
      .where(eq(schema.wallets.id, wallet.id));

    await appendLedgerEntry(tx, {
      walletId: wallet.id,
      type: "refund",
      amountKobo: opts.amountKobo,
      reasonCode: opts.reasonCode as any,
      referenceId: opts.rentalId,
      referenceType: "rental",
    });

    return true;
  });
}

/**
 * Place an EXTENSION hold (rental stays active; money moves available →
 * held). Returns null on insufficient balance so the caller can 402.
 */
export async function holdExtension(opts: {
  userId: string;
  amountKobo: bigint;
}): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.userId, opts.userId))
      .for("update");

    if (!wallet) return false;
    const available = wallet.availableKobo as bigint;
    if (available < opts.amountKobo) return false;

    await tx
      .update(schema.wallets)
      .set({
        availableKobo: available - opts.amountKobo,
        heldKobo: (wallet.heldKobo as bigint) + opts.amountKobo,
        updatedAt: new Date(),
      })
      .where(eq(schema.wallets.id, wallet.id));

    await appendLedgerEntry(tx, {
      walletId: wallet.id,
      type: "hold",
      amountKobo: opts.amountKobo,
      referenceType: "rental",
    });

    return true;
  });
}

/**
 * Capture a completed extension: apply the new expiry/extension totals to
 * the rental row (atomic active guard) + held → revenue. Returns "race"
 * when the row is no longer active (caller flags needs_reconcile — upstream
 * extended but local state moved on).
 */
export async function captureExtension(opts: {
  rentalId: string;
  days: number;
  newExpiresAt: Date;
  amountKobo: bigint;
}): Promise<"captured" | "race"> {
  return db.transaction(async (tx) => {
    // Lock the rental row first (consistent lock order: rental → wallet),
    // then compute extension totals in TYPED JS and write via .set() —
    // raw sql`${bigintValue}` sends untyped params (PG 42725).
    const [rental] = await tx
      .select()
      .from(schema.rentals)
      .where(
        and(
          eq(schema.rentals.id, opts.rentalId),
          eq(schema.rentals.status, "active"),
        ),
      )
      .for("update");

    if (!rental) return "race";

    await tx
      .update(schema.rentals)
      .set({
        expiresAt: opts.newExpiresAt,
        extendedDays: (rental.extendedDays as number) + opts.days,
        extensionChargedKobo:
          (rental.extensionChargedKobo as bigint) + opts.amountKobo,
        // Extension resolved: clear in-flight intent + any reconcile flag.
        pendingExtensionDays: 0,
        pendingExtensionKobo: 0n,
        needsReconcile: false,
        reasonCode: null,
        updatedAt: new Date(),
      })
      .where(eq(schema.rentals.id, opts.rentalId));

    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.userId, rental.userId))
      .for("update");

    if (!wallet) {
      // P1-2 (mistake-hunt): THROW — drizzle COMMITS whenever the callback
      // resolves, so returning here would commit the status transition
      // WITHOUT the capture/release or ledger entry (stranded hold +
      // solvency gap). Throw rolls the whole transaction back; retry.
      throw new Error(`[rentals] No wallet for rental ${opts.rentalId}`);
    }

    const held = wallet.heldKobo as bigint;
    await tx
      .update(schema.wallets)
      .set({
        heldKobo: held > opts.amountKobo ? held - opts.amountKobo : 0n,
        updatedAt: new Date(),
      })
      .where(eq(schema.wallets.id, wallet.id));

    await appendLedgerEntry(tx, {
      walletId: wallet.id,
      type: "capture",
      amountKobo: opts.amountKobo,
      referenceId: opts.rentalId,
      referenceType: "rental",
    });

    return "captured";
  });
}

/**
 * Record in-flight extension intent AFTER the hold is placed (days + kobo).
 * Cleared by captureExtension / releaseExtensionHold so the worker can
 * reconcile a timed-out extension without guessing amounts.
 */
export async function markExtensionPending(opts: {
  rentalId: string;
  days: number;
  amountKobo: bigint;
}): Promise<void> {
  await db
    .update(schema.rentals)
    .set({
      pendingExtensionDays: opts.days,
      pendingExtensionKobo: opts.amountKobo,
      updatedAt: new Date(),
    })
    .where(eq(schema.rentals.id, opts.rentalId));
}

/**
 * Release an extension hold after a DEFINITE upstream failure (price not
 * found, invalid params, upstream balance error) or a worker reconciliation
 * that found the upstream expiry unchanged. Clears the in-flight extension
 * intent; the rental row otherwise untouched (still active, old expiry).
 */
export async function releaseExtensionHold(opts: {
  userId: string;
  rentalId: string;
  amountKobo: bigint;
}): Promise<void> {
  await db.transaction(async (tx) => {
    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.userId, opts.userId))
      .for("update");

    if (!wallet) return;

    const held = wallet.heldKobo as bigint;
    const available = wallet.availableKobo as bigint;
    await tx
      .update(schema.wallets)
      .set({
        heldKobo: held > opts.amountKobo ? held - opts.amountKobo : 0n,
        availableKobo: available + opts.amountKobo,
        updatedAt: new Date(),
      })
      .where(eq(schema.wallets.id, wallet.id));

    await appendLedgerEntry(tx, {
      walletId: wallet.id,
      type: "release",
      amountKobo: opts.amountKobo,
      reasonCode: "provider_error" as any,
      referenceId: opts.rentalId,
      referenceType: "rental",
    });

    await tx
      .update(schema.rentals)
      .set({
        pendingExtensionDays: 0,
        pendingExtensionKobo: 0n,
        needsReconcile: false,
        reasonCode: null,
        updatedAt: new Date(),
      })
      .where(eq(schema.rentals.id, opts.rentalId));
  });
}

// ---------------------------------------------------------------------------
// Renewal reminder email (shared by webhook + worker — at most one per flag)
// ---------------------------------------------------------------------------

/**
 * Send the 48h/24h renewal notice. The CALLER must have already won the
 * atomic reminder-flag transition (at most one email per flag per rental).
 * Returns true when the email was accepted by the provider.
 */
export async function sendRentalExpiryReminder(
  userId: string,
  leadHours: 48 | 24,
): Promise<boolean> {
  const { sendEmail } = await import("../../../lib/email");

  const [user] = await db
    .select({
      email: schema.user.email,
      emailVerified: schema.user.emailVerified,
    })
    .from(schema.user)
    .where(eq(schema.user.id, userId))
    .limit(1);

  if (!user?.email || !user.emailVerified) return false;

  return sendEmail({
    to: user.email,
    subject: `Your AllOTP rental number expires in ${leadHours} hours`,
    html: `
      <div style="font-family:sans-serif;max-width:520px;margin:0 auto">
        <h2 style="color:#111">Rental expiring soon</h2>
        <p>Your AllOTP rental number expires in <strong>${leadHours} hours</strong>.</p>
        <p>Log in to AllOTP to extend it before it expires — after expiry the
        number stops receiving messages and rentals are non-refundable.</p>
        <p style="color:#666;font-size:13px">You are receiving this because you
        have an active rental on AllOTP.</p>
      </div>
    `,
    text: `Your AllOTP rental number expires in ${leadHours} hours. Log in to extend it before expiry.`,
  });
}

// ---------------------------------------------------------------------------
// Messages (append-only inbox)
// ---------------------------------------------------------------------------

/**
 * Insert one received SMS. Append-only: never UPDATE/DELETE stored rows.
 * Dedupe is two-layered:
 *  1. content check — the webhook (evt:<event_id>) and the worker poll
 *     (SMSPool message ID) can deliver the SAME SMS through two paths;
 *     identical (rental, raw_sms) content is skipped (best-effort).
 *  2. unique upstream_message_id — hard exact-once guarantee per path.
 * Returns true when a row was inserted.
 */
export async function insertRentalMessage(opts: {
  rentalId: string;
  upstreamMessageId: string;
  rawSms: string;
  receivedAt: Date;
}): Promise<boolean> {
  const existing = await db
    .select({ id: schema.rentalMessages.id })
    .from(schema.rentalMessages)
    .where(
      and(
        eq(schema.rentalMessages.rentalId, opts.rentalId),
        eq(schema.rentalMessages.rawSms, opts.rawSms),
      ),
    )
    .limit(1);
  if (existing.length > 0) return false;

  try {
    await db
      .insert(schema.rentalMessages)
      .values({
        rentalId: opts.rentalId,
        upstreamMessageId: opts.upstreamMessageId,
        rawSms: opts.rawSms,
        otpCode: extractOtpCode(opts.rawSms),
        receivedAt: opts.receivedAt,
      })
      .onConflictDoNothing({
        target: schema.rentalMessages.upstreamMessageId,
      });
    return true;
  } catch (e) {
    // Unique race on upstream_message_id — another writer won; not an error.
    if (isUniqueViolation(e)) return false;
    throw e;
  }
}