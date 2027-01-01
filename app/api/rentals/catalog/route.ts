import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { resolvePricing } from "@allotp/db";
import { rentalCostMinor } from "@allotp/providers";
import { rateLimit } from "@/lib/rate-limit";
import {
  getRentalCatalogCached,
  rentalProvider,
  rentalTierFor,
  CENT_TO_MICRO_USD,
} from "../_shared";

/**
 * GET /api/rentals/catalog — active long-term rental products with resolved
 * customer prices per duration option.
 *
 * ANONYMIZATION (docs §1): no provider names, no upstream/landed costs, no
 * catalog tag/pool/priority. Only what a customer may see: product name,
 * region, services, refund policy, and the kobo price per duration.
 *
 * Prices are resolved LIVE (current FX + active rental pricing tier rule) on
 * every call — never cached across FX changes beyond the 60s catalog-row
 * cache inside _shared.
 */

interface DurationOption {
  days: number;
  priceKobo: string | null;
  unavailableReason: string | null;
}

interface CatalogProduct {
  id: string;
  name: string;
  region: string;
  extendable: boolean;
  services: { id: string; name: string }[];
  refund: {
    refundable: boolean;
    withinHours: number;
    minDays: number;
  };
  durationOptions: DurationOption[];
}

export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const perUser = rateLimit(`rentals-catalog:user:${session.user.id}`, 30);
  if (!perUser.ok) {
    return NextResponse.json(
      { error: "Too many requests. Slow down." },
      { status: 429, headers: { "Retry-After": String(perUser.retryAfterSec) } },
    );
  }

  let rows;
  try {
    rows = await getRentalCatalogCached();
  } catch (e) {
    console.error("[rentals/catalog] catalog fetch failed:", e);
    return NextResponse.json(
      { error: "Rental catalog unavailable" },
      { status: 503 },
    );
  }

  const products: CatalogProduct[] = [];

  for (const product of rows) {
    // Services list: multi-service products need the upstream services call;
    // single-service products carry it on the catalog row.
    let services: { id: string; name: string }[] = [];
    try {
      if (product.singleService) {
        services = [{ id: product.singleService.id, name: product.singleService.name }];
      } else {
        const upstreamServices = await rentalProvider.getRentalServices(product.id);
        services = upstreamServices.map((s) => ({ id: s.id, name: s.name }));
      }
    } catch (e) {
      console.error(`[rentals/catalog] services fetch failed for ${product.id}:`, e);
      // Still list the product; the purchase route re-validates serviceId.
    }

    // Duration options (prices resolved in the loop below).
    const durationOptions: DurationOption[] = Object.keys(product.pricingUsd)
      .map((d) => Number(d))
      .filter((d) => Number.isInteger(d) && d > 0)
      .sort((a, b) => a - b)
      .map((days) => ({ days, priceKobo: null, unavailableReason: null }));

    products.push({
      id: product.id,
      name: product.name,
      region: product.region,
      extendable: product.type === 1,
      services,
      refund: {
        refundable: product.isRefundable === 1,
        withinHours: product.refundWithinHours,
        minDays: product.refundMinDays,
      },
      durationOptions,
    });
  }

  // Resolve prices (async per option; failures degrade to unavailableReason
  // on THAT option only — one bad price never sinks the whole catalog).
  for (const product of products) {
    const row = rows.find((r) => r.id === product.id)!;
    for (const option of product.durationOptions) {
      try {
        const costMinor = rentalCostMinor(row.pricingUsd, option.days);
        const pricing = await resolvePricing({
          category: "rental",
          tier: rentalTierFor(row.type, option.days),
          upstreamCostMicroUsd: BigInt(costMinor) * CENT_TO_MICRO_USD,
        });
        option.priceKobo = pricing.chargedKobo.toString();
        option.unavailableReason = null;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        option.priceKobo = null;
        option.unavailableReason = msg.includes("price_guard_exceeded")
          ? "price_guard_exceeded"
          : "pricing_unavailable";
      }
    }
  }

  return NextResponse.json({ products });
}