import { NextResponse } from "next/server";
import { getSmmCatalog } from "@/lib/catalog-smm";

/**
 * GET /api/smm/services — public SMM catalog (docs/10 §5, BACKEND-ISSUES #4).
 *
 * Returns active Default-type services with min/max bounds, the internal
 * pricing tier, and the customer price at minimum quantity. Shared loader
 * with the SSR pages (lib/catalog-smm.ts) so there is exactly one pricing
 * path.
 *
 * ANONYMIZATION / SECRET LEAK FIX (docs §1, BACKEND-ISSUES #9): the public
 * payload deliberately OMITS the loader's `rateMicroUsd` (the raw upstream
 * cost) and the `pricing` block (FX + flatFee + markupBps — the full margin
 * formula). Shipping either let any visitor recompute our exact landed cost
 * and invert our margin. Arbitrary-quantity previews go through
 * GET /api/smm/services/[id]/price?qty=N, which returns ONLY the kobo
 * amount (server-side resolution).
 *
 * No route segment config: the project runs with `cacheComponents` (Next 16),
 * which forbids `export const dynamic`. The loader's `connection()` call
 * already marks the response request-time (dynamic).
 */
export async function GET() {
  const data = await getSmmCatalog();

  // Strip the leak fields BEFORE they reach any client (the SSR loader keeps
  // them for the order-form preview until the frontend switches to the
  // price-preview endpoint / strips them — BACKEND-ISSUES #9).
  const items = data.items.map(
    ({ rateMicroUsd: _rateMicroUsd, ...safeItem }) => safeItem,
  );

  return NextResponse.json(
    { items },
    {
      headers: {
        "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
      },
    },
  );
}
