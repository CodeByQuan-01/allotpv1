import { cache } from "react";
import { connection } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db, schema, resolvePricing, getEffectiveFx } from "@allotp/db";
import type {
  CatalogTier,
  SmmCatalogData,
  SmmCatalogItem,
  SmmPricingSnapshot,
} from "@/lib/catalog-types";
import { computeSmmOrderCostMicroUsd } from "@/lib/pricing-preview";

/**
 * Server-only SMM catalog loader for /smm and /smm/order.
 *
 * The catalog HTTP route (`GET /api/smm/services`) is not deployed yet
 * (docs/BACKEND-ISSUES.md #4), and docs/10 §5 allows SSR. Reads the curated
 * `smm_services` table (active, Default type only — v1 constraint) and
 * resolves prices with the SAME backend resolver (`resolvePricing`) that
 * `POST /api/smm-orders` uses. Also returns the per-tier pricing inputs +
 * effective FX so the order form can preview any quantity client-side with
 * identical BigInt math (`lib/pricing-preview.ts`).
 *
 * Callers MUST render inside a <Suspense> boundary: `connection()` marks the
 * subtree as request-time (Cache Components).
 */

function toTier(value: string): CatalogTier {
  return value === "premium" ? "premium" : "standard";
}

async function loadSmmCatalog(): Promise<SmmCatalogData> {
  await connection();
  const [rows, rules, fx] = await Promise.all([
    db
      .select()
      .from(schema.smmServices)
      .where(
        and(
          eq(schema.smmServices.isActive, true),
          eq(schema.smmServices.type, "Default"),
        ),
      )
      .orderBy(asc(schema.smmServices.serviceName)),
    db
      .select()
      .from(schema.pricingRules)
      .where(
        and(
          eq(schema.pricingRules.category, "smm"),
          eq(schema.pricingRules.isActive, 1),
        ),
      ),
    getEffectiveFx().catch(() => null),
  ]);

  const snapshots = new Map<CatalogTier, SmmPricingSnapshot>();
  if (fx) {
    for (const rule of rules) {
      const tier = toTier(rule.tier);
      if (snapshots.has(tier)) continue;
      snapshots.set(tier, {
        fxRateMicroNgN: fx.fxRateMicroNgN.toString(),
        flatFeeKobo: (rule.flatFeeKobo as bigint).toString(),
        markupBps: rule.markupBps,
        roundingStepKobo: (rule.roundingStepKobo as bigint).toString(),
      });
    }
  }
  const pricing =
    snapshots.has("standard") && snapshots.has("premium")
      ? {
          standard: snapshots.get("standard")!,
          premium: snapshots.get("premium")!,
        }
      : null;

  const items = await Promise.all(
    rows.map(async (row): Promise<SmmCatalogItem> => {
      // Backend pricing tier rule: refill-enabled services price as premium.
      const tier: CatalogTier = row.refill ? "premium" : "standard";
      const rateMicroUsd = (row.rateMicroUsd as bigint | null) ?? 0n;
      const minQty = row.min ?? 0;
      const maxQty = row.max ?? 0;
      const hasBounds = minQty > 0 && maxQty >= minQty;
      const orderable =
        hasBounds &&
        row.japServiceId != null &&
        row.moreThanPanelServiceId != null &&
        rateMicroUsd > 0n;

      let priceAtMinKobo: string | null = null;
      if (orderable) {
        try {
          const resolved = await resolvePricing({
            category: "smm",
            tier,
            upstreamCostMicroUsd: computeSmmOrderCostMicroUsd(
              rateMicroUsd,
              BigInt(minQty),
            ),
          });
          priceAtMinKobo = resolved.chargedKobo.toString();
        } catch {
          priceAtMinKobo = null;
        }
      }

      return {
        id: row.id,
        category: row.category,
        metric: row.metric,
        serviceName: row.serviceName,
        minQuantity: minQty,
        maxQuantity: maxQty,
        refill: row.refill,
        cancel: row.cancel,
        tier,
        rateMicroUsd: rateMicroUsd.toString(),
        orderable,
        priceAtMinKobo,
      };
    }),
  );

  return { items, pricing };
}

/**
 * `cache()` collapses repeated calls within a single request — the landing
 * page renders the catalog from several sections, so they share one DB read.
 */
export const getSmmCatalog = cache(loadSmmCatalog);
