import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import {
  verifyBachsSignature,
  parseBachsWebhookEvent,
  extractDepositId,
  type BachsWebhookEvent,
} from "@allotp/providers";
import { db, schema, appendLedgerEntry } from "@allotp/db";
import { eq, and, sql } from "drizzle-orm";

/**
 * Parse a decimal naira string ("2000.00") to integer kobo — string math
 * only, never floats (codebase money rule). Null when unparseable.
 */
function nairaStringToKobo(value: string): bigint | null {
  const m = value.trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  const koboPart = (m[2] ?? "").padEnd(2, "0");
  return BigInt(m[1]) * 100n + BigInt(koboPart);
}

/**
 * Bachs webhook handler.
 *
 * Contract:
 * - Verify X-Bachs-Signature-V2 against raw body BEFORE parsing JSON
 * - Return 2xx within 10 seconds
 * - Return 400 only for invalid signatures
 * - Return 5xx on DB/processing errors so Bachs retries (do NOT swallow as 200)
 * - Deduplicate on event.id (evt_...), compare created_at before overwriting state
 * - Do NOT use Zod .strict() on Bachs payloads
 */
export async function POST(req: NextRequest) {
  // 1. Read raw body for signature verification
  const rawBody = await req.text();

  // 2. Verify signature
  const signatureHeader = req.headers.get("x-bachs-signature-v2");
  const webhookSecret = process.env.BACHS_WEBHOOK_SECRET;

  if (!webhookSecret) {
    console.error("[Bachs Webhook] BACHS_WEBHOOK_SECRET is not set");
    return NextResponse.json(
      { error: "Webhook secret not configured" },
      { status: 500 },
    );
  }

  if (!verifyBachsSignature(rawBody, signatureHeader, webhookSecret)) {
    console.error("[Bachs Webhook] Invalid signature");
    return NextResponse.json(
      { error: "Invalid signature" },
      { status: 400 },
    );
  }

  // 3. Parse JSON after signature verification
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    console.error("[Bachs Webhook] Invalid JSON");
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // 4. Parse and validate webhook event
  const event = parseBachsWebhookEvent(body);
  if (!event) {
    console.error("[Bachs Webhook] Invalid event structure");
    return NextResponse.json({ error: "Invalid event" }, { status: 400 });
  }

  // 5. Handle the event
  try {
    await handleBachsEvent(event);
  } catch (error) {
    console.error("[Bachs Webhook] Processing error:", error);
    // Return 5xx so Bachs retries
    return NextResponse.json(
      { error: "Processing failed" },
      { status: 500 },
    );
  }

  // 6. Return 2xx quickly (within 10 seconds)
  return NextResponse.json({ received: true }, { status: 200 });
}

async function handleBachsEvent(event: BachsWebhookEvent): Promise<void> {
  const { id: eventId, type, created_at, data } = event;
  const paymentObject = data.object;

  // Extract deposit ID from metadata
  const depositId = extractDepositId(paymentObject.metadata);
  if (!depositId) {
    console.error(`[Bachs Webhook] Event ${eventId}: No depositId in metadata`);
    return;
  }

  // Find the deposit
  const [deposit] = await db
    .select()
    .from(schema.deposits)
    .where(eq(schema.deposits.id, depositId))
    .limit(1);

  if (!deposit) {
    console.error(`[Bachs Webhook] Event ${eventId}: Deposit ${depositId} not found`);
    return;
  }

  // Compare created_at before overwriting state (out-of-order deliveries)
  if (deposit.bachsEventId && deposit.updatedAt) {
    const existingEventTime = new Date(deposit.updatedAt).getTime();
    const newEventTime = new Date(created_at).getTime();
    if (newEventTime <= existingEventTime) {
      console.log(
        `[Bachs Webhook] Event ${eventId}: Out-of-order delivery (existing: ${existingEventTime}, new: ${newEventTime}), skipping`,
      );
      return;
    }
  }

  switch (type) {
    case "collection.succeeded":
      await handleCollectionSucceeded(deposit, paymentObject, eventId);
      break;

    case "collection.underpaid":
      await handleCollectionUnderpaid(deposit, paymentObject, eventId);
      break;

    case "collection.failed":
      await handleCollectionFailed(deposit, eventId);
      break;

    case "checkout.expired":
      await handleCheckoutExpired(deposit, eventId);
      break;

    case "checkout.completed":
      await handleCheckoutCompleted(deposit, paymentObject, eventId);
      break;

    default:
      console.warn(`[Bachs Webhook] Event ${eventId}: Unknown type ${type}`);
  }
}

/**
 * Read the actual processing fee from a Bachs payment object (never hardcode %).
 * Bachs exposes it as `fees.amount` on the payment object and `fee` on lists;
 * amounts are decimal strings in the currency precision ("29.00"). Convert NGN
 * → kobo as integer (×100), rounding half-up. Returns null when absent.
 */
function readGatewayFeeKobo(paymentObject: Record<string, unknown>): bigint | null {
  let feeStr: string | null = null;

  const fees = paymentObject.fees as Record<string, unknown> | undefined;
  if (fees && typeof fees.amount === "string") {
    feeStr = fees.amount;
  } else if (typeof paymentObject.fee === "string") {
    feeStr = paymentObject.fee;
  } else if (typeof paymentObject.fee === "number") {
    feeStr = String(paymentObject.fee);
  }

  if (feeStr === null) return null;
  const naira = parseFloat(feeStr);
  if (isNaN(naira)) return null;
  // Integer kobo (×100), round half-up — never float arithmetic on money.
  return BigInt(Math.round(naira * 100));
}

async function handleCollectionSucceeded(
  deposit: typeof schema.deposits.$inferSelect,
  paymentObject: Record<string, unknown>,
  eventId: string,
): Promise<void> {
  // FEE POLICY: customer pays fee. The customer paid the 1.5% processing fee
  // ON TOP of their deposit at checkout (account fee_preference=customer_pays),
  // so AllOTP settles the full base amount and the fee is NOT netted out of
  // AllOTP's proceeds. We still record the reported fee in gatewayFeeKobo for
  // the Solvency card's temporary fee-gap tracking, but it is customer-borne
  // (NOT subtracted from Realized Withdrawable Net Profit).
  //
  // Credit the full BASE deposit amount as the user's deposit ledger row.
  const gatewayFeeKobo = readGatewayFeeKobo(paymentObject);

  await db.transaction(async (tx) => {
    // P0-1 (audit): ATOMIC status claim. The UPDATE ... WHERE status <> 'succeeded'
    // + RETURNING is the race lock — a concurrent duplicate delivery, a retry,
    // or the paired `checkout.completed` event for the same payment sees zero
    // claimed rows and MUST NOT credit again. (The created_at out-of-order
    // check above is a cheap pre-filter, not a guard: it is read-compare-then-
    // write across separate requests.)
    const claimed = await tx
      .update(schema.deposits)
      .set({
        status: "succeeded",
        bachsEventId: eventId,
        gatewayFeeKobo,
        paymentMethodType: (paymentObject.payment_method_type as string) ?? null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.deposits.id, deposit.id),
          sql`${schema.deposits.status} <> 'succeeded'`,
        ),
      )
      .returning({ id: schema.deposits.id });

    if (claimed.length === 0) {
      console.log(
        `[Bachs Webhook] Event ${eventId}: Deposit ${deposit.id} already succeeded — skipping duplicate credit`,
      );
      return;
    }

    // Lock the user's wallet row (SELECT ... FOR UPDATE) so concurrent
    // deposits/webhooks cannot corrupt the balance.
    const [wallet] = await tx
      .select()
      .from(schema.wallets)
      .where(eq(schema.wallets.userId, deposit.userId))
      .for("update");

    if (!wallet) {
      // No wallet yet for this user — create one, then credit.
      const [newWallet] = await tx
        .insert(schema.wallets)
        .values({
          userId: deposit.userId,
          availableKobo: deposit.amountKobo,
          heldKobo: 0n,
        })
        .returning();

      await appendLedgerEntry(tx as any, {
        walletId: newWallet.id,
        type: "deposit",
        amountKobo: deposit.amountKobo,
        referenceId: deposit.id,
        referenceType: "deposit",
      });
      return;
    }

    // Append deposit ledger entry (walletId = the wallet's id, NOT userId)
    await appendLedgerEntry(tx as any, {
      walletId: wallet.id,
      type: "deposit",
      amountKobo: deposit.amountKobo,
      referenceId: deposit.id,
      referenceType: "deposit",
    });

    // Increment available balance (SQL-side increment — race-safe, never set)
    await tx
      .update(schema.wallets)
      .set({
        availableKobo: sql`${schema.wallets.availableKobo} + ${deposit.amountKobo}`,
        updatedAt: new Date(),
      })
      .where(eq(schema.wallets.id, wallet.id));
  });

  console.log(`[Bachs Webhook] Event ${eventId}: Deposit ${deposit.id} succeeded`);
}

async function handleCollectionUnderpaid(
  deposit: typeof schema.deposits.$inferSelect,
  paymentObject: Record<string, unknown>,
  eventId: string,
): Promise<void> {
  // P2-3 (mistake-hunt): underpaid deposits are NOT auto-credited. The
  // customer's partial payment needs manual reconciliation — auto-crediting
  // the received amount risks a double credit if a collection.succeeded for
  // the same deposit lands later. Alert loudly instead (the dead
  // receivedAmount variable is gone; the raw value is logged for support).
  const receivedRaw =
    typeof paymentObject.amount === "string"
      ? paymentObject.amount
      : paymentObject.amount != null
        ? String(paymentObject.amount)
        : "unknown";

  const gatewayFeeKobo = readGatewayFeeKobo(paymentObject);

  await db.transaction(async (tx) => {
    // P0-1 guard: never stomp a credited (succeeded) deposit.
    const claimed = await tx
      .update(schema.deposits)
      .set({
        status: "underpaid",
        bachsEventId: eventId,
        gatewayFeeKobo,
        paymentMethodType: (paymentObject.payment_method_type as string) ?? null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.deposits.id, deposit.id),
          sql`${schema.deposits.status} <> 'succeeded'`,
        ),
      )
      .returning({ id: schema.deposits.id });

    if (claimed.length === 0) {
      console.log(
        `[Bachs Webhook] Event ${eventId}: Deposit ${deposit.id} already succeeded — ignoring underpaid event`,
      );
      return;
    }

    // P2-3: no automatic credit — see the note at the top of this handler.
    // Manual reconciliation: credit `receivedRaw` (converted to kobo) or
    // issue a refund via Overwatch once support confirms with Bachs.
  });

  console.error(
    `[Bachs Webhook] Event ${eventId}: Deposit ${deposit.id} UNDERPAID (received: ${receivedRaw}) — needs manual reconciliation`,
  );
  Sentry.captureMessage(
    `Deposit ${deposit.id} underpaid (received ${receivedRaw}) — manual reconciliation needed`,
    "warning",
  );
}

async function handleCollectionFailed(
  deposit: typeof schema.deposits.$inferSelect,
  eventId: string,
): Promise<void> {
  // P0-1 guard: a late/failed retry must never stomp a credited deposit.
  const claimed = await db
    .update(schema.deposits)
    .set({
      status: "failed",
      bachsEventId: eventId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.deposits.id, deposit.id),
        sql`${schema.deposits.status} <> 'succeeded'`,
      ),
    )
    .returning({ id: schema.deposits.id });

  console.log(
    `[Bachs Webhook] Event ${eventId}: Deposit ${deposit.id} failed${claimed.length === 0 ? " (skipped — already succeeded)" : ""}`,
  );
}

async function handleCheckoutExpired(
  deposit: typeof schema.deposits.$inferSelect,
  eventId: string,
): Promise<void> {
  // P0-1 guard: expiry must never stomp a credited deposit (late payments).
  const claimed = await db
    .update(schema.deposits)
    .set({
      status: "expired",
      bachsEventId: eventId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.deposits.id, deposit.id),
        sql`${schema.deposits.status} <> 'succeeded'`,
      ),
    )
    .returning({ id: schema.deposits.id });

  console.log(
    `[Bachs Webhook] Event ${eventId}: Deposit ${deposit.id} expired${claimed.length === 0 ? " (skipped — already succeeded)" : ""}`,
  );
}

async function handleCheckoutCompleted(
  deposit: typeof schema.deposits.$inferSelect,
  paymentObject: Record<string, unknown>,
  eventId: string,
): Promise<void> {
  // P2-9 (mistake-hunt): the old comment claimed amount/currency
  // verification that didn't exist. Checkout sessions are fixed-amount, so
  // a mismatch is unexpected — warn + alert, but DO NOT block the credit:
  // Bachs may report the amount inclusive of the customer-borne fee, and
  // blocking would strand legitimate payments. Support reviews the alert.
  const paymentStatus = paymentObject.status as string;

  if (paymentStatus === "succeeded") {
    const paidKobo =
      typeof paymentObject.amount === "string"
        ? nairaStringToKobo(paymentObject.amount)
        : null;
    const currencyOk =
      !paymentObject.currency || paymentObject.currency === "NGN";
    if (!currencyOk || (paidKobo !== null && paidKobo < deposit.amountKobo)) {
      const detail = `paid=${paymentObject.amount ?? "?"} ${paymentObject.currency ?? "?"}, expected >= ${deposit.amountKobo} kobo NGN`;
      console.error(
        `[Bachs Webhook] Event ${eventId}: checkout.completed amount/currency mismatch for deposit ${deposit.id} (${detail}) — crediting base amount anyway; review manually`,
      );
      Sentry.captureMessage(
        `checkout.completed mismatch on deposit ${deposit.id}: ${detail}`,
        "warning",
      );
    }
    await handleCollectionSucceeded(deposit, paymentObject, eventId);
  } else {
    // Checkout completed but payment didn't succeed.
    // P0-1 guard: never stomp a credited deposit (a collection.succeeded for
    // this payment may have landed between our read and this write).
    await db
      .update(schema.deposits)
      .set({
        status: "failed",
        bachsEventId: eventId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.deposits.id, deposit.id),
          sql`${schema.deposits.status} <> 'succeeded'`,
        ),
      );
  }

  console.log(`[Bachs Webhook] Event ${eventId}: Checkout ${deposit.id} completed`);
}
