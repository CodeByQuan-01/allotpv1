import { NextRequest, NextResponse } from "next/server";
import { db, schema } from "@allotp/db";
import { sql, eq } from "drizzle-orm";
import { requireOverwatch } from "@/lib/overwatch";

/**
 * GET /api/overwatch/solvency — Solvency & Runway card (Phase 6).
 *
 * Owner Profit Withdrawal Invariant (docs §4.5): never withdraw cash covering
 * unspent customer wallet balances. Tracks:
 *  - User Liability: sum(available_kobo + held_kobo) across all wallets
 *  - Upstream Provider Float: balances sitting at upstream providers (USD)
 *  - Realized Withdrawable Net Profit:
 *      captured_orders_kobo - landed_cost_kobo - refunds_kobo - payout_costs
 *    NOTE: gateway_fee_kobo is NOT subtracted — the fee is CUSTOMER-BORNE
 *    (fee_preference = customer_pays), so it does not reduce AllOTP's proceeds.
 */
export async function GET(req: NextRequest) {
  const guard = await requireOverwatch(req);
  if (!guard.ok) return guard.response;

  // --- User Liability: sum(available + held) across all wallets ---
  const [liability] = await db
    .select({
      total: sql<bigint>`COALESCE(SUM(available_kobo + held_kobo), 0)`,
      available: sql<bigint>`COALESCE(SUM(available_kobo), 0)`,
      held: sql<bigint>`COALESCE(SUM(held_kobo), 0)`,
    })
    .from(schema.wallets);

  // --- OTP orders: captured revenue + COGS ---
  // P0-2 follow-through: delivered OTP orders land in 'received' (hold is
  // captured via captureOrderHold at delivery); 'captured' is kept for
  // fulfilment-confirmed/legacy rows. Previously this filtered a status no
  // code ever set, so OTP revenue/COGS were permanently 0.
  const [otpCaptured] = await db
    .select({
      revenue: sql<bigint>`COALESCE(SUM(charged_kobo), 0)`,
      cogs: sql<bigint>`COALESCE(SUM(landed_cost_kobo), 0)`,
    })
    .from(schema.orders)
    .where(sql`${schema.orders.status} IN ('received', 'captured')`);

  // --- SMM orders: completed + partial (net of partial refunds) ---
  const [smmDelivered] = await db
    .select({
      revenue: sql<bigint>`COALESCE(SUM(charged_kobo - COALESCE(refunded_kobo, 0)), 0)`,
      cogs: sql<bigint>`COALESCE(SUM(landed_cost_kobo), 0)`,
    })
    .from(schema.smmOrders)
    .where(sql`${schema.smmOrders.status} IN ('completed', 'partial')`);

  // --- Refunds issued (OTP refunded/released + SMM canceled) ---
  const [otpRefunds] = await db
    .select({
      total: sql<bigint>`COALESCE(SUM(charged_kobo), 0)`,
    })
    .from(schema.orders)
    .where(sql`${schema.orders.status} IN ('refunded', 'released')`);

  const [smmRefunds] = await db
    .select({
      total: sql<bigint>`COALESCE(SUM(charged_kobo), 0)`,
    })
    .from(schema.smmOrders)
    .where(eq(schema.smmOrders.status, "canceled"));

  // --- Upstream Provider Float (USD) ---
  // OTP providers store integer cents; SMM providers store micro-USD (1e6).
  // Normalize everything to integer USD cents.
  const providerRows = await db
    .select({
      provider: schema.providerBalances.provider,
      currency: schema.providerBalances.currency,
      balanceMinor: schema.providerBalances.balanceMinor,
      fetchedAt: schema.providerBalances.fetchedAt,
    })
    .from(schema.providerBalances);

  const providerFloat = providerRows.map((row) => {
    const isSmm = row.provider === "jap" || row.provider === "morethanpanel";
    // micro-USD → cents: divide by 10_000 (1 cent = 10_000 micro-USD)
    const usdCents = isSmm
      ? Number((row.balanceMinor as bigint) / 10_000n)
      : Number(row.balanceMinor as bigint);
    return {
      provider: row.provider,
      usdCents,
      fetchedAt: row.fetchedAt,
    };
  });
  const totalProviderFloatUsdCents = providerFloat.reduce(
    (sum, p) => sum + p.usdCents,
    0,
  );

  // --- Realized Withdrawable Net Profit (NGN kobo) ---
  // gateway_fee_kobo NOT subtracted (customer-borne). payout_and_infra_costs
  // tracked separately (₦50 flat per NGN payout) — 0 until payouts are recorded.
  const capturedOrdersKobo = (otpCaptured.revenue as bigint) + (smmDelivered.revenue as bigint);
  const landedCostKobo = (otpCaptured.cogs as bigint) + (smmDelivered.cogs as bigint);
  const refundsKobo = (otpRefunds.total as bigint) + (smmRefunds.total as bigint);
  const payoutAndInfraCostsKobo = 0n; // TODO: track ₦50/payout + infra in Phase 7

  const realizedNetProfitKobo =
    capturedOrdersKobo - landedCostKobo - refundsKobo - payoutAndInfraCostsKobo;

  return NextResponse.json({
    userLiability: {
      totalKobo: (liability.total as bigint).toString(),
      availableKobo: (liability.available as bigint).toString(),
      heldKobo: (liability.held as bigint).toString(),
    },
    upstreamProviderFloat: {
      totalUsdCents: totalProviderFloatUsdCents,
      byProvider: providerFloat,
    },
    realizedWithdrawableNetProfit: {
      capturedOrdersKobo: capturedOrdersKobo.toString(),
      landedCostKobo: landedCostKobo.toString(),
      refundsKobo: refundsKobo.toString(),
      payoutAndInfraCostsKobo: payoutAndInfraCostsKobo.toString(),
      // gateway_fee_kobo intentionally excluded (customer-borne fee policy)
      netKobo: realizedNetProfitKobo.toString(),
    },
    withdrawalInvariant: {
      // Never withdraw cash covering unspent customer wallet balances.
      // Actual bank balance is tracked externally; this flags the liability floor.
      doNotWithdrawBelowKobo: (liability.total as bigint).toString(),
    },
  });
}
