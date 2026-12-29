import { NextRequest, NextResponse } from "next/server";
import { verifySmspoolSignature } from "@allotp/providers";
import { db, schema, appendLedgerEntry } from "@allotp/db";
import { eq, and, sql } from "drizzle-orm";

/**
 * SMSPool webhook handler.
 *
 * Contract:
 * - Verify X-SMSPool-Signature (t=<unix time>,v1=<hex HMAC-SHA256 of "<t>.<rawBody>">,
 *   5-min replay window) against the RAW body before parsing JSON.
 * - Dedupe via X-SMSPool-Event-Id (unchanged across retries).
 * - Answer with ANY 2xx within 5 seconds.
 * - Non-2xx responses retry after 15, 45, and 90 seconds; HTTP 410 stops retries.
 *
 * Events handled (Phase 4 — one-time OTP focus):
 * - order.code: SMS arrived. Prefer order_code, code, full_code, unix_timestamp
 *   over legacy orderid, sms, full_sms, type, timestamp.
 * - order.status (opt-in): order ended without a code (expired, refunded, cancelled)
 *   — speeds up guaranteed auto-refunds.
 * - rental.* / balance.low / subaccount.spend_limit / webhook.test: acknowledged,
 *   logged, no-op for Phase 4 (rentals are Phase 4b).
 */
export async function POST(req: NextRequest) {
  // 1. Read raw body for signature verification
  const rawBody = await req.text();

  // 2. Verify signature
  const signatureHeader = req.headers.get("x-smspool-signature");
  const webhookSecret = process.env.SMSPOOL_WEBHOOK_SECRET;

  if (webhookSecret) {
    if (!verifySmspoolSignature(rawBody, signatureHeader, webhookSecret)) {
      console.error("[SMSPool Webhook] Invalid signature");
      // 400 for invalid signature (Bachs-style); SMSPool retries on non-2xx
      return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
    }
  } else if (process.env.NODE_ENV === "production") {
    // M-3: FAIL CLOSED. An unconfigured secret in production must never
    // disable auth — that handed unauthenticated callers the ability to
    // complete/refund orders. Dev (mocks) still skips verification.
    console.error(
      "[SMSPool Webhook] SMSPOOL_WEBHOOK_SECRET not set — rejecting (fail closed)",
    );
    return NextResponse.json(
      { error: "Webhook auth not configured" },
      { status: 503 },
    );
  }
  // Dev without a secret: skip verification (the local mock doesn't sign).

  // 3. Dedupe via X-SMSPool-Event-Id
  const eventId = req.headers.get("x-smspool-event-id");
  if (eventId) {
    const existing = await db
      .select()
      .from(schema.idempotencyKeys)
      .where(eq(schema.idempotencyKeys.key, `smspool:${eventId}`))
      .limit(1);

    if (existing.length > 0 && existing[0].status === "processed") {
      // Duplicate already-processed webhook → return 200 OK immediately, do nothing
      return NextResponse.json({ received: true, duplicate: true }, { status: 200 });
    }
  }

  // 4. Parse JSON after signature verification
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const event = body.event as string | undefined;
  if (!event) {
    return NextResponse.json({ error: "Missing event" }, { status: 400 });
  }

  try {
    await handleSmspoolEvent(event, body, eventId);
  } catch (error) {
    console.error(`[SMSPool Webhook] Error handling ${event}:`, error);
    // Return 5xx on DB/processing errors so SMSPool retries (15/45/90s)
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }

  // 5. Mark event processed (dedup)
  if (eventId) {
    try {
      await db
        .insert(schema.idempotencyKeys)
        .values({
          key: `smspool:${eventId}`,
          provider: "smspool",
          eventId,
          status: "processed",
          processedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.idempotencyKeys.key,
          set: { status: "processed", processedAt: new Date() },
        });
    } catch {
      // Non-fatal
    }
  }

  // 6. Return 2xx within 5 seconds
  return NextResponse.json({ received: true }, { status: 200 });
}

async function handleSmspoolEvent(
  event: string,
  body: Record<string, unknown>,
  eventId: string | null,
): Promise<void> {
  switch (event) {
    case "order.code":
      await handleOrderCode(body);
      break;
    case "order.status":
      await handleOrderStatus(body);
      break;
    case "rental.sms":
    case "rental.auto_extend":
    case "rental.expiring":
      // Phase 4b — rentals. Acknowledge and no-op for now.
      console.log(`[SMSPool Webhook] ${event} received (Phase 4b — no-op)`);
      break;
    case "balance.low":
      console.warn(`[SMSPool Webhook] balance.low alert: ${JSON.stringify(body)}`);
      break;
    case "subaccount.spend_limit":
      console.log(`[SMSPool Webhook] subaccount.spend_limit (unused)`);
      break;
    case "webhook.test":
      console.log(`[SMSPool Webhook] webhook.test — OK`);
      break;
    default:
      console.warn(`[SMSPool Webhook] Unknown event: ${event}`);
  }
}

/**
 * order.code: SMS arrived for one-time order.
 * Prefer order_code, code, full_code, unix_timestamp over legacy
 * orderid, sms, full_sms, type, timestamp.
 */
async function handleOrderCode(body: Record<string, unknown>): Promise<void> {
  // Prefer modern fields, fall back to legacy
  const orderId = String(body.order_id ?? body.orderid ?? "");
  const code = (body.order_code ?? body.code ?? body.full_code) as string | undefined;
  const fullSms = (body.full_sms ?? body.sms) as string | undefined;

  if (!orderId) {
    console.error("[SMSPool Webhook] order.code: missing order id");
    return;
  }

  // Atomic transition: only update if order is still pending (cancel-vs-SMS race lock)
  const result = await db
    .update(schema.orders)
    .set({
      status: "received",
      otpCode: code ?? null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.orders.upstreamOrderId, orderId),
        eq(schema.orders.upstreamProvider, "smspool"),
        eq(schema.orders.status, "pending"),
      ),
    )
    .returning();

  if (result.length === 0) {
    // Order not found or already in a terminal/canceling state — race lock blocked this
    console.log(`[SMSPool Webhook] order.code ${orderId}: order not pending (race lock or terminal state)`);
    return;
  }

  console.log(`[SMSPool Webhook] order.code ${orderId}: code received`);
}

/**
 * order.status (opt-in): one-time order ended without a code.
 * status: expired, refunded, or cancelled — speeds up guaranteed auto-refunds.
 */
async function handleOrderStatus(body: Record<string, unknown>): Promise<void> {
  const orderId = String(body.order_id ?? body.orderid ?? "");
  const status = body.status as string | undefined; // expired | refunded | cancelled

  if (!orderId || !status) {
    console.error("[SMSPool Webhook] order.status: missing order id or status");
    return;
  }

  // Map SMSPool terminal statuses to auto-refund reason codes
  let reasonCode: string;
  let newStatus: string;

  switch (status) {
    case "expired":
      reasonCode = "otp_expired";
      newStatus = "expired";
      break;
    case "refunded":
      reasonCode = "no_sms_received";
      newStatus = "refunded";
      break;
    case "cancelled":
      reasonCode = "user_canceled";
      newStatus = "cancelled";
      break;
    default:
      reasonCode = "provider_error";
      newStatus = "failed";
  }

  // Find the order and auto-refund (release hold → refund to wallet)
  const [order] = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.upstreamOrderId, orderId),
        eq(schema.orders.upstreamProvider, "smspool"),
      ),
    )
    .limit(1);

  if (!order) {
    console.log(`[SMSPool Webhook] order.status ${orderId}: order not found`);
    return;
  }

  if (order.status === "received" || order.status === "captured") {
    // Code already arrived — no refund
    console.log(`[SMSPool Webhook] order.status ${orderId}: already ${order.status}, no refund`);
    return;
  }

  await db.transaction(async (tx) => {
    // Atomic status transition with race lock
    const updated = await tx
      .update(schema.orders)
      .set({
        status: newStatus,
        reasonCode,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.orders.id, order.id),
          sql`${schema.orders.status} IN ('pending', 'canceling')`,
        ),
      )
      .returning();

    if (updated.length === 0) {
      // Race: order transitioned (e.g., SMS arrived first) — block refund
      console.log(`[SMSPool Webhook] order.status ${orderId}: race lock blocked refund`);
      return;
    }

    // Auto-refund: release the hold and refund to the non-withdrawable wallet
    await releaseHoldAndRefund(tx, order);
  });

  console.log(`[SMSPool Webhook] order.status ${orderId}: auto-refunded (${reasonCode})`);
}

/**
 * Release a held amount and refund to the wallet.
 * Hold was placed on order creation; release returns it to available.
 */
async function releaseHoldAndRefund(
  tx: any,
  order: typeof schema.orders.$inferSelect,
): Promise<void> {
  // Find the user's wallet — row-locked (FOR UPDATE) so the
  // read-modify-write below is race-safe, matching every other refund path.
  const [wallet] = await tx
    .select()
    .from(schema.wallets)
    .where(eq(schema.wallets.userId, order.userId))
    .limit(1)
    .for("update");

  if (!wallet) {
    console.error(`[SMSPool Webhook] No wallet for user ${order.userId}`);
    return;
  }

  // Release the hold: move held_kobo back to available_kobo. Typed-JS math
  // via .set() — raw sql`${bigintValue}` sends untyped params (PG 42725
  // "operator is not unique").
  const held = wallet.heldKobo as bigint;
  const available = wallet.availableKobo as bigint;
  const amount = order.chargedKobo as bigint;
  await tx
    .update(schema.wallets)
    .set({
      heldKobo: held > amount ? held - amount : 0n,
      availableKobo: available + amount,
      updatedAt: new Date(),
    })
    .where(eq(schema.wallets.id, wallet.id));

  // Append release ledger entry
  await appendLedgerEntry(tx, {
    walletId: wallet.id,
    type: "release",
    amountKobo: order.chargedKobo,
    reasonCode: (order.reasonCode as any) ?? "no_sms_received",
    referenceId: order.id,
    referenceType: "order",
  });
}
