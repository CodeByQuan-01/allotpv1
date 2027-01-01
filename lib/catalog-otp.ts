import { cache } from "react";
import { connection } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db, schema, resolvePricing } from "@allotp/db";
import type { CatalogTier, OtpCatalogItem } from "@/lib/catalog-types";

/**
 * Server-only OTP catalog loader for /services and /services/[app].
 *
 * The catalog HTTP route (`GET /api/services`) is not deployed yet
 * (docs/BACKEND-ISSUES.md #4), and docs/10 §4 allows SSR. Reads the curated
 * `otp_services` table and resolves customer prices with the SAME backend
 * resolver (`resolvePricing`) that `POST /api/orders` uses — so the price
 * shown is the price charged.
 *
 * Callers MUST render inside a <Suspense> boundary: `connection()` marks the
 * subtree as request-time (Cache Components) so the page shell prerenders
 * without touching the database.
 */

const CENT_TO_MICRO_USD = 10_000n; // 1 USD cent = 10_000 micro-USD

const COUNTRY_LABELS: Record<number, string> = {
  0: "Any country",
  1: "United States",
  7: "Russia",
  27: "South Africa",
  33: "France",
  34: "Spain",
  39: "Italy",
  44: "United Kingdom",
  49: "Germany",
  52: "Mexico",
  55: "Brazil",
  62: "Indonesia",
  63: "Philippines",
  81: "Japan",
  86: "China",
  91: "India",
  92: "Pakistan",
  234: "Nigeria",
  254: "Kenya",
  380: "Ukraine",
  966: "Saudi Arabia",
  971: "United Arab Emirates",
};

export function countryLabel(code: number): string {
  return COUNTRY_LABELS[code] ?? `Country ${code}`;
}

function toTier(value: string): CatalogTier {
  return value === "premium" ? "premium" : "standard";
}

/**
 * OTP catalog — active services + resolved customer price (integer kobo).
 * Request-time (`connection()`): render inside Suspense.
 */
async function loadOtpCatalog(): Promise<OtpCatalogItem[]> {
  await connection();
  const rows = await db
    .select()
    .from(schema.otpServices)
    .where(eq(schema.otpServices.isActive, true))
    .orderBy(asc(schema.otpServices.displayName));

  return Promise.all(
    rows.map(async (row): Promise<OtpCatalogItem> => {
      const tier = toTier(row.tier);
      const base = {
        serviceKey: row.serviceKey,
        displayName: row.displayName,
        countryCode: row.countryCode,
        countryLabel: countryLabel(row.countryCode),
        tier,
      };
      try {
        const pricing = await resolvePricing({
          category: "otp",
          tier,
          upstreamCostMicroUsd:
            BigInt(row.upstreamCostCents) * CENT_TO_MICRO_USD,
        });
        return { ...base, priceKobo: pricing.chargedKobo.toString() };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        return {
          ...base,
          priceKobo: null,
          unavailableReason: msg.includes("price_guard_exceeded")
            ? "price_guard_exceeded"
            : "unavailable",
        };
      }
    }),
  );
}

/**
 * `cache()` collapses repeated calls within a single request — the landing
 * page renders the catalog from several sections, so they share one DB read.
 */
export const getOtpCatalog = cache(loadOtpCatalog);

/** Single OTP catalog item by service key, or null if missing/inactive. */
export async function getOtpService(
  serviceKey: string,
): Promise<OtpCatalogItem | null> {
  const catalog = await getOtpCatalog();
  return catalog.find((item) => item.serviceKey === serviceKey) ?? null;
}
