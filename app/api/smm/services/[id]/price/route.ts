import { NextRequest, NextResponse } from "next/server";
import { db, schema, resolvePricing } from "@allotp/db";
import { orderCostMicroUsd } from "@allotp/providers";
import { eq, and } from "drizzle-orm";

/**
 * GET /api/smm/services/[id]/price?qty=N — server-side price preview
 * (BACKEND-ISSUES #9, the SMM cost/margin leak fix).
 *
 * Returns ONLY the customer price in integer kobo. The upstream rate
 * (`rateMicroUsd`) and the margin formula (markupBps / flatFeeKobo / FX)
 * are NEVER exposed — they were leaking via the public catalog payload,
 * which let any visitor recompute our exact landed cost and invert our
 * margin (docs §1 anonymization). The order form previews arbitrary
 * quantities by calling THIS endpoint per quantity change.
 *
 * Math is the backend's own resolver (`resolvePricing` + `orderCostMicroUsd`)
 * — the price shown here is the price POST /api/smm-orders charges.
 *
 * Public + cheap (two indexed queries, short shared cache). No auth/rate
 * limit beyond the platform WAF — same posture as the catalog route.
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json(
      { error: "Invalid service id" },
      { status: 400 },
    );
  }

  const rawQty = req.nextUrl.searchParams.get("qty");
  const qty = Number(rawQty ?? "");
  if (!Number.isInteger(qty) || qty <= 0) {
    return NextResponse.json(
      { error: "qty must be a positive integer" },
      { status: 400 },
    );
  }

  const [service] = await db
    .select()
    .from(schema.smmServices)
    .where(
      and(
        eq(schema.smmServices.id, id),
        eq(schema.smmServices.isActive, true),
        eq(schema.smmServices.type, "Default"),
      ),
    )
    .limit(1);
  if (!service) {
    return NextResponse.json({ error: "Service not found" }, { status: 404 });
  }

  const min = service.min ?? 0;
  const max = service.max ?? 0;
  if ((min > 0 && qty < min) || (max > 0 && qty > max)) {
    return NextResponse.json(
      { error: "Quantity out of range for this service" },
      { status: 400 },
    );
  }

  const rate = service.rateMicroUsd as bigint | null;
  const cacheHeaders = {
    "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
  };

  if (!rate || rate <= 0n) {
    return NextResponse.json(
      { priceKobo: null, unavailableReason: "unavailable" },
      { status: 422, headers: cacheHeaders },
    );
  }

  // Backend tier rule (same as the catalog/loader): refill-enabled services
  // price as premium.
  const tier = service.refill ? ("premium" as const) : ("standard" as const);

  try {
    const resolved = await resolvePricing({
      category: "smm",
      tier,
      upstreamCostMicroUsd: orderCostMicroUsd(rate, BigInt(qty)),
    });
    return NextResponse.json(
      { priceKobo: resolved.chargedKobo.toString(), qty },
      { headers: cacheHeaders },
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg.includes("price_guard_exceeded")) {
      return NextResponse.json(
        { priceKobo: null, unavailableReason: "price_guard_exceeded" },
        { status: 422, headers: cacheHeaders },
      );
    }
    console.error("[smm price preview] pricing failed:", e);
    return NextResponse.json(
      { priceKobo: null, unavailableReason: "unavailable" },
      { status: 503, headers: cacheHeaders },
    );
  }
}
