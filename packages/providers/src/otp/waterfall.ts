import { db, schema } from "@allotp/db";
import { eq, desc } from "drizzle-orm";
import {
  type OtpProvider,
  type OtpProviderName,
  type BuyNumberParams,
  type BoughtNumber,
  ProviderError,
  FAILOVER_ERROR_TYPES,
  OTP_WATERFALL,
} from "./types";
import { isAvailable, recordSuccess, recordFailure } from "./circuit-breaker";

/**
 * 3-Tier Waterfall Routing (OTP-A → OTP-B → OTP-C).
 *
 * Strictly pre-dispatch only: failover happens BEFORE an upstream order ID is
 * returned. Once a provider returns an order ID, never fail over — mark
 * needs_reconcile on timeout instead.
 *
 * Pre-flight check (mandatory before dispatch):
 *   cached_balance_minor >= order_upstream_cost_minor + safety_floor_minor
 * Default safety floor: $2.00 (200 cents) per OTP provider.
 *
 * Stale balance (> 30 min): block dispatch to that provider until refreshed.
 *
 * Every failover hop logs a failover audit event in Overwatch.
 */

const SAFETY_FLOOR_MINOR = 200; // $2.00 in cents per OTP provider
const STALE_BALANCE_MS = 30 * 60 * 1000; // 30 minutes

export interface WaterfallDeps {
  providers: Record<OtpProviderName, OtpProvider>;
  /** Order id for audit logging (optional). */
  orderId?: string;
}

export interface FailoverHop {
  from: OtpProviderName;
  to: OtpProviderName;
  reason:
    | "insufficient_balance"
    | "circuit_breaker_cooldown"
    | "stale_balance"
    | "pre_order_refusal"
    | "provider_disabled";
  detail?: Record<string, unknown>;
}

export interface WaterfallResult {
  bought: BoughtNumber;
  hops: FailoverHop[];
}

/** Read cached balance for a provider from Postgres. */
async function getCachedBalance(provider: OtpProviderName): Promise<{ balanceMinor: bigint; fetchedAt: Date } | null> {
  const rows = await db
    .select()
    .from(schema.providerBalances)
    .where(eq(schema.providerBalances.provider, provider))
    .limit(1);
  if (rows.length === 0) return null;
  return { balanceMinor: rows[0].balanceMinor, fetchedAt: rows[0].fetchedAt };
}

/**
 * Read the set of providers disabled via Overwatch (provider_settings.is_enabled).
 * Disabled providers are skipped in the waterfall (pre-dispatch failover).
 * If the table is empty/unreachable, treat all as enabled (fail-open).
 */
async function getDisabledProviders(): Promise<Set<string>> {
  try {
    const rows = await db
      .select({
        provider: schema.providerSettings.provider,
        isEnabled: schema.providerSettings.isEnabled,
      })
      .from(schema.providerSettings);
    return new Set(rows.filter((r) => !r.isEnabled).map((r) => r.provider));
  } catch {
    return new Set();
  }
}

/** Log a failover audit event (Overwatch). */
async function logFailoverHop(hop: FailoverHop, orderId?: string): Promise<void> {
  try {
    await db.insert(schema.failoverAuditEvents).values({
      orderId: orderId ?? null,
      fromProvider: hop.from,
      toProvider: hop.to,
      reason: hop.reason,
      detail: hop.detail ?? null,
    });
  } catch {
    // Non-fatal: audit logging must never block dispatch
  }
}

/**
 * Route a buy request through the 3-tier waterfall.
 * Returns the first successful purchase, or throws the last error if all
 * tiers fail pre-dispatch.
 */
export async function routeThroughWaterfall(
  deps: WaterfallDeps,
  params: BuyNumberParams,
): Promise<WaterfallResult> {
  const { providers, orderId } = deps;
  const hops: FailoverHop[] = [];

  // Overwatch provider toggles: skip providers disabled in provider_settings.
  const disabled = await getDisabledProviders();

  for (let i = 0; i < OTP_WATERFALL.length; i++) {
    const name = OTP_WATERFALL[i];
    const provider = providers[name];
    const nextProvider = i < OTP_WATERFALL.length - 1 ? OTP_WATERFALL[i + 1] : null;

    // --- Pre-flight check 0: Overwatch enable/disable toggle ---
    if (disabled.has(name)) {
      if (nextProvider) {
        const hop: FailoverHop = { from: name, to: nextProvider, reason: "provider_disabled" };
        hops.push(hop);
        await logFailoverHop(hop, orderId);
        continue;
      }
      throw new ProviderError("server_error", `All OTP providers exhausted (last: ${name} disabled)`, undefined, name);
    }

    // --- Pre-flight check 1: circuit breaker availability ---
    if (!isAvailable(name)) {
      if (nextProvider) {
        const hop: FailoverHop = { from: name, to: nextProvider, reason: "circuit_breaker_cooldown" };
        hops.push(hop);
        await logFailoverHop(hop, orderId);
        continue;
      }
      throw new ProviderError("server_error", `All OTP providers exhausted (last: ${name} in cooldown)`, undefined, name);
    }

    // --- Pre-flight check 2: cached balance + safety floor + staleness ---
    const cached = await getCachedBalance(name);
    const now = Date.now();

    if (cached) {
      const ageMs = now - cached.fetchedAt.getTime();
      const isStale = ageMs > STALE_BALANCE_MS;

      if (isStale) {
        // Stale balance: block dispatch until refreshed (unless secondary is fresh)
        if (nextProvider) {
          const hop: FailoverHop = {
            from: name,
            to: nextProvider,
            reason: "stale_balance",
            detail: { ageMs, fetchedAt: cached.fetchedAt.toISOString() },
          };
          hops.push(hop);
          await logFailoverHop(hop, orderId);
          continue;
        }
        // Last tier with stale balance — still attempt (no better option), but log
        console.warn(`[Waterfall] ${name} balance stale (${ageMs}ms) but it is the last tier; attempting dispatch`);
      } else {
        // Pre-flight: cached_balance_minor >= order_upstream_cost_minor + safety_floor_minor
        // For the waterfall we check against the max_price ceiling as a proxy for order cost
        const estimatedCost = BigInt(params.maxPriceMinor ?? 0);
        const required = estimatedCost + BigInt(SAFETY_FLOOR_MINOR);
        if (cached.balanceMinor < required) {
          if (nextProvider) {
            const hop: FailoverHop = {
              from: name,
              to: nextProvider,
              reason: "insufficient_balance",
              detail: {
                cachedBalance: cached.balanceMinor.toString(),
                required: required.toString(),
                safetyFloor: SAFETY_FLOOR_MINOR,
              },
            };
            hops.push(hop);
            await logFailoverHop(hop, orderId);
            continue;
          }
          // Last tier: attempt anyway if it's the only option left
          console.warn(`[Waterfall] ${name} balance ${cached.balanceMinor} < required ${required}, but it is the last tier; attempting`);
        }
      }
    } else {
      // No cached balance at all — treat as unverified; attempt dispatch on last tier only
      if (nextProvider) {
        const hop: FailoverHop = { from: name, to: nextProvider, reason: "stale_balance", detail: { reason: "no_cached_balance" } };
        hops.push(hop);
        await logFailoverHop(hop, orderId);
        continue;
      }
    }

    // --- Dispatch to this provider ---
    try {
      // Use the tier-specific service ID for this app (they differ per provider).
      const providerService = params.servicesByProvider?.[name];
      const effectiveParams = providerService
        ? { ...params, service: providerService }
        : params;
      const bought = await provider.buyNumber(effectiveParams);
      recordSuccess(name);
      return { bought, hops };
    } catch (error) {
      recordFailure(name, error);

      const isFailoverError =
        error instanceof ProviderError && FAILOVER_ERROR_TYPES.has(error.type);

      if (!isFailoverError || !nextProvider) {
        // Non-failover error (e.g. INVALID_KEY, RATE_LIMITED) or last tier — rethrow
        throw error;
      }

      // Pre-dispatch failover: no upstream order ID was returned, so it's safe
      const hop: FailoverHop = {
        from: name,
        to: nextProvider,
        reason: "pre_order_refusal",
        detail: {
          errorType: error instanceof ProviderError ? error.type : "unknown",
          message: error instanceof Error ? error.message : String(error),
        },
      };
      hops.push(hop);
      await logFailoverHop(hop, orderId);
      // continue to next tier
    }
  }

  throw new ProviderError("unknown", "Waterfall exhausted all tiers", undefined);
}
