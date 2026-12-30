import { NextResponse } from "next/server";
import { getOtpCatalog } from "@/lib/catalog-otp";

/**
 * GET /api/services — public OTP catalog (docs/10 §4, BACKEND-ISSUES #4).
 *
 * Returns the curated `otp_services` rows with customer prices resolved by
 * the SAME backend resolver (`resolvePricing`) that POST /api/orders uses —
 * the price shown is the price charged. Shared loader with the SSR pages
 * (lib/catalog-otp.ts) so there is exactly one pricing path.
 *
 * ANONYMIZATION (docs §1): no provider names, no upstream/landed costs —
 * only serviceKey, display name, country, internal tier, and priceKobo.
 *
 * Public + cheap (few rows, short-lived cache). Prices change when pricing
 * rules / FX change, so the shared cache is deliberately short.
 *
 * No route segment config: the project runs with `cacheComponents` (Next 16),
 * which forbids `export const dynamic`. The loader's `connection()` call
 * already marks the response request-time (dynamic).
 */
export async function GET() {
  const services = await getOtpCatalog();
  return NextResponse.json(
    { services },
    {
      headers: {
        "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
      },
    },
  );
}
