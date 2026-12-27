import { NextRequest, NextResponse } from "next/server";
import { db, schema } from "@allotp/db";
import { eq, and } from "drizzle-orm";

/**
 * HeroSMS webhook handler.
 *
 * Contract: always return 200 OK fast (getStatusV2 polling is the fallback).
 * HeroSMS sends webhook payloads when an SMS arrives or an order status changes.
 *
 * Best-effort processing: update order status/code if the payload matches a
 * pending order. Never block the response on processing — return 200 immediately.
 */
export async function POST(req: NextRequest) {
  // Read body (best-effort)
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    // Ignore malformed body — still return 200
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

  for (const payload of payloads) {
    const orderId = String(payload.order_id ?? payload.orderId ?? "");
    const status = payload.status as number | string | undefined;
    const code = (payload.code ?? payload.full_sms) as string | undefined;

    if (!orderId) continue;

    // Map status to our order status
    let newStatus: string | null = null;
    if (status === 2 || code) {
      newStatus = "received";
    } else if (status === 3) {
      newStatus = "refunded";
    } else if (status === 8) {
      newStatus = "cancelled";
    }

    if (!newStatus) continue;

    // Atomic transition with race lock (only if pending)
    await db
      .update(schema.orders)
      .set({
        status: newStatus,
        otpCode: newStatus === "received" ? (code ?? null) : undefined,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.orders.upstreamOrderId, orderId),
          eq(schema.orders.upstreamProvider, "herosms"),
          eq(schema.orders.status, "pending"),
        ),
      );
  }
}

// HeroSMS may also ping via GET for verification
export async function GET() {
  return NextResponse.json({ status: "ok" }, { status: 200 });
}
