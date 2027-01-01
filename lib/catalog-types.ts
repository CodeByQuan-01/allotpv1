/**
 * Pure catalog types shared by the server catalog loaders (`lib/catalog.ts`)
 * and the client components that render them.
 *
 * Keep this file free of database/server imports — client components import
 * these types directly.
 */

export type CatalogTier = "standard" | "premium";

export type OtpCatalogItem = {
  serviceKey: string;
  displayName: string;
  /** Numeric country code (0 = any/auto). */
  countryCode: number;
  /** Human label for the country code ("Any country", "Nigeria", …). */
  countryLabel: string;
  /** Internal pricing tier used to compute the price (never an upstream name). */
  tier: CatalogTier;
  /** Final customer price in integer kobo (string), or null if unavailable. */
  priceKobo: string | null;
  /** Why the price is unavailable (only set when priceKobo is null). */
  unavailableReason?: "price_guard_exceeded" | "unavailable";
};

export type SmmPricingSnapshot = {
  /** Effective FX rate in micro-NGN per USD (string integer). */
  fxRateMicroNgN: string;
  /** Flat fee in kobo (string integer). */
  flatFeeKobo: string;
  /** Markup in basis points. */
  markupBps: number;
  /** Rounding step in kobo (string integer). */
  roundingStepKobo: string;
};

export type SmmCatalogItem = {
  id: string;
  category: string;
  metric: string;
  serviceName: string;
  minQuantity: number;
  maxQuantity: number;
  /** Refill enabled by the provider (also selects the premium pricing tier). */
  refill: boolean;
  /** Cancellation enabled by the provider. */
  cancel: boolean;
  /** Internal pricing tier (refill-enabled services price as premium). */
  tier: CatalogTier;
  /** Provider rate per 1,000 units in micro-USD (string integer). */
  rateMicroUsd: string;
  /** True when the service is fully mapped on both panels + has bounds. */
  orderable: boolean;
  /** Customer price for the minimum quantity (integer kobo string), if resolvable. */
  priceAtMinKobo: string | null;
};

export type SmmCatalogData = {
  items: SmmCatalogItem[];
  /**
   * Pricing inputs per tier for exact client-side price previews (same BigInt
   * math the backend uses). Null if FX / pricing rules are not configured.
   */
  pricing: Record<CatalogTier, SmmPricingSnapshot> | null;
};
