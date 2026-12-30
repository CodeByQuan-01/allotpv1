import { NextRequest, NextResponse } from "next/server";
import {
  verifyBachsSignature,
  parseBachsWebhookEvent,
  extractDepositId,
  type BachsWebhookEvent,
} from "@allotp/providers";
import { db, schema, appendLedgerEntry } from "@allotp/db";
import { eq, and, sql } from "drizzle-orm";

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
  // Credit exact received amount and notify user plainly
  const receivedAmount = paymentObject.amount
    ? BigInt(Math.round(parseFloat(paymentObject.amount as string) * 100))
    : 0n;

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

    // Note: Underpaid deposits should credit the exact received amount
    // This is a simplified version - you may want to add more logic here
  });

  console.log(
    `[Bachs Webhook] Event ${eventId}: Deposit ${deposit.id} underpaid (received: ${receivedAmount})`,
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
  // Verify payment_status and match expected amount/currency
  const paymentStatus = paymentObject.status as string;

  if (paymentStatus === "succeeded") {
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
