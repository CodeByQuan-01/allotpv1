import { NextRequest, NextResponse } from "next/server";
import { verifySmspoolSignature, parseRentalWebhookEvent, expiringLeadHours } from "@allotp/providers";
import { db, schema, appendLedgerEntry, captureOrderHold } from "@allotp/db";
import { eq, and, sql } from "drizzle-orm";
import * as Sentry from "@sentry/nextjs";
import {
  insertRentalMessage,
  markRentalNeedsReconcile,
  sendRentalExpiryReminder,
} from "@/app/api/rentals/_shared";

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
 * Events handled:
 * Phase 4 (one-time OTP):
 * - order.code: SMS arrived. Prefer order_code, code, full_code, unix_timestamp
 *   over legacy orderid, sms, full_sms, type, timestamp.
 * - order.status (opt-in): order ended without a code (expired, refunded, cancelled)
 *   — speeds up guaranteed auto-refunds.
 * Phase 4b (rentals — fail closed: rental.* WITHOUT an event id → 400):
 * - rental.sms: SMS arrived on a rental. `full_sms` ONLY (no pre-extracted
 *   code) → store append-only + extract the OTP locally via regex.
 * - rental.expiring: 48h/24h renewal notice → set the reminder flag (at most
 *   one email per flag) — never charges anything.
 * - rental.auto_extend: surprise auto-extension → CHARGE NOTHING; flag
 *   needs_reconcile + Sentry alert (auto-extend stays off by default).
 * Others:
 * - balance.low / subaccount.spend_limit / webhook.test: acknowledged, logged.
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

  // 4b. FAIL CLOSED for rental events: no event id → no dedupe possible →
  //     reject with 400 so SMSPool retries with a well-formed delivery.
  if (event.startsWith("rental.") && !eventId) {
    console.error(`[SMSPool Webhook] ${event}: missing event id (fail closed)`);
    return NextResponse.json({ error: "Missing event id" }, { status: 400 });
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
      await handleRentalSms(body, eventId);
      break;
    case "rental.expiring":
      await handleRentalExpiring(body, eventId);
      break;
    case "rental.auto_extend":
      await handleRentalAutoExtend(body, eventId);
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

  // P2-12 consistency: an order.code event without a code can't be fulfilled
  // — leave the order pending so the batch poller (or a later event) fetches
  // it instead of stranding a codeless "received".
  if (!code) {
    console.log(
      `[SMSPool Webhook] order.code ${orderId}: no code in payload — leaving order pending`,
    );
    return;
  }

  // P0-2: atomic pending→received + hold capture (wallet math + capture
  // ledger entry in ONE transaction — the old status-only flip left
  // held_kobo stranded forever and solvency blind to OTP revenue).
  // Race lock: IN ('pending','canceling') — capture vs refund, first wins.
  const [order] = await db
    .select({
      id: schema.orders.id,
      userId: schema.orders.userId,
      chargedKobo: schema.orders.chargedKobo,
    })
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.upstreamOrderId, orderId),
        eq(schema.orders.upstreamProvider, "smspool"),
        sql`${schema.orders.status} IN ('pending', 'canceling')`,
      ),
    )
    .limit(1);

  if (!order) {
    // Order not found or already terminal — race lock blocked this
    console.log(`[SMSPool Webhook] order.code ${orderId}: order not pending (race lock or terminal state)`);
    return;
  }

  await captureOrderHold({
    orderId: order.id,
    userId: order.userId,
    amountKobo: order.chargedKobo,
    otpCode: code,
  });

  console.log(`[SMSPool Webhook] order.code ${orderId}: code received (hold captured)`);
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

// ---------------------------------------------------------------------------
// Phase 4b — rental.* events
// ---------------------------------------------------------------------------

/**
 * rental.sms: SMS arrived on a rental number.
 * Payload carries `full_sms` ONLY — extract the OTP code locally.
 * Append-only insert (dedupe: unique upstream_message_id = evt:<event_id>,
 * plus a content check so the worker's poll path can't double-store).
 * Unknown rental_code → 200 + log (never 4xx: SMSPool would retry forever).
 */
async function handleRentalSms(
  body: Record<string, unknown>,
  headerEventId: string | null,
): Promise<void> {
  const parsed = parseRentalWebhookEvent(body);
  if (!parsed || parsed.event !== "rental.sms") {
    console.warn("[SMSPool Webhook] rental.sms: malformed payload");
    return;
  }

  const [rental] = await db
    .select({ id: schema.rentals.id, status: schema.rentals.status })
    .from(schema.rentals)
    .where(
      and(
        eq(schema.rentals.upstreamOrderId, parsed.rentalCode),
        eq(schema.rentals.upstreamProvider, "smspool"),
      ),
    )
    .limit(1);

  if (!rental) {
    // Unknown/expired-out rental code — acknowledge, log, move on.
    console.log(`[SMSPool Webhook] rental.sms: unknown rental_code ${parsed.rentalCode}`);
    return;
  }

  const receivedAt =
    parsed.unixTimestamp !== null
      ? new Date(parsed.unixTimestamp * 1000)
      : new Date();

  const inserted = await insertRentalMessage({
    rentalId: rental.id,
    // Header event id is the dedupe anchor (unchanged across retries).
    upstreamMessageId: `evt:${headerEventId ?? parsed.eventId}`,
    rawSms: parsed.fullSms,
    receivedAt,
  });

  console.log(
    `[SMSPool Webhook] rental.sms ${parsed.rentalCode}: ${inserted ? "stored" : "duplicate"}`,
  );
}

/**
 * rental.expiring: 48h/24h renewal notice (docs/06 §rental.expiring).
 * Sets the reminder flag atomically — at most ONE email per flag — and never
 * charges anything. Email failure is logged, not fatal (flag already set;
 * the in-app banner is driven by the same flags).
 */
async function handleRentalExpiring(
  body: Record<string, unknown>,
  _headerEventId: string | null,
): Promise<void> {
  const parsed = parseRentalWebhookEvent(body);
  if (!parsed || parsed.event !== "rental.expiring") {
    console.warn("[SMSPool Webhook] rental.expiring: malformed payload");
    return;
  }

  const leadHours = expiringLeadHours(parsed);
  if (leadHours !== 48 && leadHours !== 24) {
    console.warn(
      `[SMSPool Webhook] rental.expiring: unparseable lead time for ${parsed.rentalCode}`,
    );
    return;
  }

  const [rental] = await db
    .select({
      id: schema.rentals.id,
      userId: schema.rentals.userId,
      reminderSent48h: schema.rentals.reminderSent48h,
      reminderSent24h: schema.rentals.reminderSent24h,
    })
    .from(schema.rentals)
    .where(
      and(
        eq(schema.rentals.upstreamOrderId, parsed.rentalCode),
        eq(schema.rentals.upstreamProvider, "smspool"),
      ),
    )
    .limit(1);

  if (!rental) {
    console.log(`[SMSPool Webhook] rental.expiring: unknown rental_code ${parsed.rentalCode}`);
    return;
  }

  const flagColumn =
    leadHours === 48 ? schema.rentals.reminderSent48h : schema.rentals.reminderSent24h;
  const alreadySent =
    leadHours === 48 ? rental.reminderSent48h : rental.reminderSent24h;
  if (alreadySent) {
    // Flag already set (webhook retry or worker fired it first) — no second email.
    return;
  }

  // Atomic flag transition: only the winner emails.
  const updated = await db
    .update(schema.rentals)
    .set(
      leadHours === 48
        ? { reminderSent48h: true, updatedAt: new Date() }
        : { reminderSent24h: true, updatedAt: new Date() },
    )
    .where(and(eq(schema.rentals.id, rental.id), eq(flagColumn, false)))
    .returning({ id: schema.rentals.id });

  if (updated.length === 0) return; // concurrent path already fired it

  // At most one email per flag — the atomic transition above is the gate.
  const ok = await sendRentalExpiryReminder(rental.userId, leadHours as 48 | 24);

  console.log(
    `[SMSPool Webhook] rental.expiring ${parsed.rentalCode}: ${leadHours}h reminder ${ok ? "emailed" : "not emailed (unverified/failed — logged)"}`,
  );
}

/**
 * rental.auto_extend: surprise auto-extension (we keep SMSPool's
 * /rental/auto_extend OFF by default — docs/05). CHARGE NOTHING: the
 * customer never consented to a silent renewal. Flag needs_reconcile +
 * Sentry alert so Overwatch can review the rental's real expiry/charge.
 */
async function handleRentalAutoExtend(
  body: Record<string, unknown>,
  _headerEventId: string | null,
): Promise<void> {
  const parsed = parseRentalWebhookEvent(body);
  if (!parsed || parsed.event !== "rental.auto_extend") {
    console.warn("[SMSPool Webhook] rental.auto_extend: malformed payload");
    return;
  }

  const [rental] = await db
    .select({ id: schema.rentals.id, status: schema.rentals.status })
    .from(schema.rentals)
    .where(
      and(
        eq(schema.rentals.upstreamOrderId, parsed.rentalCode),
        eq(schema.rentals.upstreamProvider, "smspool"),
      ),
    )
    .limit(1);

  if (!rental) {
    console.log(`[SMSPool Webhook] rental.auto_extend: unknown rental_code ${parsed.rentalCode}`);
    return;
  }

  // NEVER charge for an auto-extension. Flag + alert only.
  await markRentalNeedsReconcile(rental.id);
  Sentry.captureMessage(
    `rental.auto_extend fired (${parsed.success ? "success" : "failed"}${parsed.reason ? `, reason=${parsed.reason}` : ""}) — rental ${rental.id}, NO charge applied`,
    "warning",
  );

  console.warn(
    `[SMSPool Webhook] rental.auto_extend ${parsed.rentalCode}: flagged needs_reconcile (no charge)`,
  );
}
