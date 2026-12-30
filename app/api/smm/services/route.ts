import { NextResponse } from "next/server";
import { getSmmCatalog } from "@/lib/catalog-smm";

/**
 * GET /api/smm/services — public SMM catalog (docs/10 §5, BACKEND-ISSUES #4).
 *
 * Returns `SmmCatalogData` (lib/catalog-types.ts): active Default-type
 * services with min/max bounds, the internal pricing tier, and the
 * customer price at minimum quantity — plus the per-tier pricing inputs +
 * effective FX so clients can preview any quantity with identical BigInt
 * math (lib/pricing-preview.ts). Shared loader with the SSR pages
 * (lib/catalog-smm.ts) so there is exactly one pricing path.
 *
 * ANONYMIZATION (docs §1): no panel names (JAP / MoreThanPanel), no upstream
 * order — `rateMicroUsd` is the internal rate used for price previews, not a
 * provider identity.
 *
 * No route segment config: the project runs with `cacheComponents` (Next 16),
 * which forbids `export const dynamic`. The loader's `connection()` call
 * already marks the response request-time (dynamic).
 */
export async function GET() {
  const data = await getSmmCatalog();
  return NextResponse.json(data, {
    headers: {
      "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
    },
  });
}
