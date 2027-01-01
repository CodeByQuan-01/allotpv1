import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { createCheckoutSession } from "@allotp/providers";
import { db, schema } from "@allotp/db";
import { eq } from "drizzle-orm";
import { rateLimit, clientIp } from "@/lib/rate-limit";

const MINIMUM_DEPOSIT_KOBO = 100000n; // ₦1,000 minimum deposit (well above corridor minimums)

/**
 * Create a deposit checkout session.
 *
 * Flow:
 * 1. Require authenticated user
 * 2. Validate minimum deposit amount (₦1,000)
 * 3. Create a deposit record in the database
 * 4. Call Bachs to create a checkout session
 * 5. Update the deposit with the Bachs checkout ID
 * 6. Return the checkout URL to the client
 */
export async function POST(req: NextRequest) {
  // 1. Require authenticated user
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 1b. Require verified email before deposits (docs §5: emailVerified gate).
  if (!session.user.emailVerified) {
    return NextResponse.json(
      { error: "Email not verified. Check your inbox for the verification link." },
      { status: 403 },
    );
  }

  // 2. Parse and validate request body
  let body: { amountKobo?: string | number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // 2b. Validate BEFORE BigInt conversion (M-1: BigInt("abc") and BigInt(1.5)
  // throw RangeError → uncaught 500 with an empty body). Accept digits-only
  // kobo strings or safe integers; anything else is a clean 400.
  const rawAmount = body.amountKobo;
  // P2-4 (mistake-hunt): cap digit length — a 20+ digit string passes an
  // unbounded /^\d+$/ but overflows the int8 column (PG 22003 → 500) and
  // burns CPU in BigInt conversion. 15 digits ≪ int8 max (9.2e18).
  const amountValid =
    rawAmount !== undefined &&
    (typeof rawAmount === "string"
      ? /^\d{1,15}$/.test(rawAmount)
      : typeof rawAmount === "number" && Number.isSafeInteger(rawAmount) && rawAmount >= 0);
  if (!amountValid) {
    return NextResponse.json(
      { error: "amountKobo must be a non-negative integer (kobo)" },
      { status: 400 },
    );
  }
  const amountKobo = BigInt(rawAmount);

  if (amountKobo < MINIMUM_DEPOSIT_KOBO) {
    return NextResponse.json(
      {
        error: `Minimum deposit is ₦${Number(MINIMUM_DEPOSIT_KOBO) / 100}`,
        minimumKobo: MINIMUM_DEPOSIT_KOBO.toString(),
      },
      { status: 400 },
    );
  }

  // 2c. P1-7 (audit): money-adjacent route — per-user AND per-IP limits.
  // Every call INSERTs a deposits row and fires an outbound Bachs API call
  // (their quota); orders/smm-orders already comply, deposits didn't.
  // P2-6: placed AFTER body validation so 400s (typo'd amounts, minimum
  // violations) don't burn the quota — legitimate retry flows keep budget.
  const ip = clientIp(req.headers);
  const perUser = rateLimit(`deposits:user:${session.user.id}`, 5);
  const perIp = rateLimit(`deposits:ip:${ip}`, 10);
  if (!perUser.ok || !perIp.ok) {
    return NextResponse.json(
      { error: "Too many requests. Slow down." },
      {
        status: 429,
        headers: {
          "Retry-After": String(Math.max(perUser.retryAfterSec, perIp.retryAfterSec)),
        },
      },
    );
  }

  try {
    // 3. Create deposit record (pending status)
    const [deposit] = await db
      .insert(schema.deposits)
      .values({
        userId: session.user.id,
        amountKobo,
        status: "pending",
        expiresAt: new Date(Date.now() + 30 * 60 * 1000), // 30 minutes from now
      })
      .returning();

    // 4. Call Bachs to create checkout session
    const checkoutSession = await createCheckoutSession({
      amountKobo,
      depositId: deposit.id,
      metadata: {
        depositId: deposit.id,
        userId: session.user.id,
      },
    });

    // 5. Update deposit with Bachs checkout ID
    await db
      .update(schema.deposits)
      .set({
        bachsCheckoutId: checkoutSession.id,
        updatedAt: new Date(),
      })
      .where(eq(schema.deposits.id, deposit.id));

    // 6. Return checkout URL to client
    return NextResponse.json({
      depositId: deposit.id,
      checkoutUrl: checkoutSession.checkout_url,
      expiresAt: checkoutSession.expires_at,
    });
  } catch (error) {
    console.error("[Deposit Create] Error:", error);
    return NextResponse.json(
      { error: "Failed to create deposit" },
      { status: 500 },
    );
  }
}
