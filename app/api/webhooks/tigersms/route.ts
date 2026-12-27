import { NextRequest, NextResponse } from "next/server";
import { db, schema } from "@allotp/db";
import { eq, and } from "drizzle-orm";

/**
 * Tiger SMS webhook handler.
 *
 * Contract: configure webhook in Tiger SMS cabinet for instant delivery;
 * use getStatus polling (every few seconds) as fallback. Always return 200 OK fast.
 *
 * Best-effort processing: update order status/code if the payload matches a
 * pending order. Never block the response on processing.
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
    console.error("[TigerSMS Webhook] Processing error:", err);
  });

  // Always return 200 OK fast
  return NextResponse.json({ status: "ok" }, { status: 200 });
}

async function processPayload(body: Record<string, unknown>): Promise<void> {
  // Tiger SMS webhook payload shape:
  // { order_id, status, code? } or plain-text status tokens
  const orderId = String(body.order_id ?? body.orderId ?? "");
  const status = body.status as number | string | undefined;
  const code = (body.code ?? body.full_sms) as string | undefined;

  if (!orderId) return;

  // Map status
  let newStatus: string | null = null;
  if (status === 2 || code) {
    newStatus = "received";
  } else if (status === 3) {
    newStatus = "refunded";
  } else if (status === 8 || status === "STATUS_REJECTED") {
    newStatus = "cancelled";
  }

  if (!newStatus) return;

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
        eq(schema.orders.upstreamProvider, "tigersms"),
        eq(schema.orders.status, "pending"),
      ),
    );
}

export async function GET() {
  return NextResponse.json({ status: "ok" }, { status: 200 });
}
