import { NextRequest, NextResponse } from "next/server";
import { db, schema, refundOrderHold, captureOrderHold } from "@allotp/db";
import { eq, and, sql } from "drizzle-orm";
import { timingSafeEqual } from "node:crypto";

/**
 * HeroSMS webhook handler.
 *
 * Contract: always return 200 OK fast (getStatusV2 polling is the fallback).
 * HeroSMS sends webhook payloads when an SMS arrives or an order status changes.
 *
 * Security (H-2, DAST 2026-12-29): fail-closed shared-secret gate.
 * - HEROSMS_WEBHOOK_SECRET set  → request must present it (header
 *   `x-webhook-secret`, query `?token=`, or body `secret`/`token` — cabinets
 *   vary). Constant-time compare. Mismatch → 401.
 * - Secret unset                → allowed in development ONLY (local mocks
 *   don't sign); production rejects with 503 (fail closed, Bachs/SMSPool
 *   aligned). An unauthenticated caller could otherwise flip pending orders
 *   (inject OTP codes / fake refunds) given an enumerable upstreamOrderId.
 *
 * Money safety: refunded/cancelled payloads go through refundOrderHold —
 * an atomic pending→refunded transition + row-locked hold release + ledger
 * entry. Flipping status alone strands the hold in `held` forever.
 */
function webhookAuthorized(
  req: NextRequest,
  body: Record<string, unknown>,
): boolean {
  const secret = process.env.HEROSMS_WEBHOOK_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production"; // dev-only fallback
  const provided =
    req.headers.get("x-webhook-secret") ??
    req.nextUrl.searchParams.get("token") ??
    String(body.secret ?? body.token ?? "");
  if (!provided) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(provided);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  // Read body (best-effort)
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    // Ignore malformed body — the auth gate below still applies.
  }

  if (!webhookAuthorized(req, body)) {
    console.error("[HeroSMS Webhook] Rejected: missing/invalid webhook secret");
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // Process asynchronously (don't block the 200 response)
  processPayload(body).catch((err) => {
    console.error("[HeroSMS Webhook] Processing error:", err);
  });

  // Always return 200 OK fast
  return NextResponse.json({ status: "ok" }, { status: 200 });
}

async function processPayload(body: Record<string, unknown>): Promise<void> {
  // HeroSMS webhook payload shape (SMS-Activate compatible):
  // { order_id, status, code?, full_sms? } or array of such objects
  const payloads = Array.isArray(body) ? body : [body];

  // P2-8 (mistake-hunt): per-payload isolation — one malformed payload (or
  // a thrown DB error, e.g. captureOrderHold's no-wallet guard) must not
  // abort the remaining payloads in the batch. Anything dropped here is
  // covered by the getStatusV2 polling fallback.
  for (const payload of payloads) {
    try {
      await processOnePayload(payload);
    } catch (error) {
      console.error("[HeroSMS Webhook] Payload processing error:", error);
    }
  }
}

async function processOnePayload(payload: Record<string, unknown>): Promise<void> {
  const orderId = String(payload.order_id ?? payload.orderId ?? "");
  const status = payload.status as number | string | undefined;
  const code = (payload.code ?? payload.full_sms) as string | undefined;

  if (!orderId) return;

  // Map status to our order status
  let newStatus: string | null = null;
  // P2-12: "received" requires an actual code — a status-2 payload without
  // one would store otpCode:null AND drop the order from the poller's
  // pending sweep, so the code could never be fetched. Leave it pending.
  if (code) {
    newStatus = "received";
  } else if (status === 3) {
    newStatus = "refunded";
  } else if (status === 8) {
    newStatus = "cancelled";
  }

  if (!newStatus) return;

  if (newStatus === "received") {
    // P0-2: atomic pending→received + hold capture (wallet math + capture
    // ledger entry in one transaction — previously the status flipped but
    // held_kobo was never released, so "held" grew forever).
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
          eq(schema.orders.upstreamProvider, "herosms"),
          sql`${schema.orders.status} IN ('pending', 'canceling')`,
        ),
      )
      .limit(1);
    if (order) {
      await captureOrderHold({
        orderId: order.id,
        userId: order.userId,
        amountKobo: order.chargedKobo,
        otpCode: code ?? null,
      });
    }
    return;
  }

  // refunded / cancelled: guarded release (never status-only — see header).
  // P2-8: match the capture branch's race window — a provider-side
  // cancel/refund for a 'canceling' order must also release the hold.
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
        eq(schema.orders.upstreamProvider, "herosms"),
        sql`${schema.orders.status} IN ('pending', 'canceling')`,
      ),
    )
    .limit(1);

  if (!order) return; // race: already terminal (worker/polled it first)

  await refundOrderHold({
    orderId: order.id,
    userId: order.userId,
    amountKobo: order.chargedKobo,
    reasonCode: newStatus === "refunded" ? "no_sms_received" : "provider_error",
    newStatus: newStatus as "refunded" | "cancelled",
  });
}

// HeroSMS may also ping via GET for verification
export async function GET() {
  return NextResponse.json({ status: "ok" }, { status: 200 });
}