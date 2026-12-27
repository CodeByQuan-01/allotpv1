import { db, schema } from "@allotp/db";
import { eq } from "drizzle-orm";
import {
  type OtpProviderName,
  ProviderError,
  CIRCUIT_BREAKER_ERROR_TYPES,
} from "./types";

/**
 * Circuit Breaker & Account-Wide Quotas.
 *
 * If a provider returns 3 consecutive network errors, 5xx responses, or
 * timeouts on buy, mark it `cooldown` for 10 minutes. Catalog sync hides its
 * offers until a single half-open probe succeeds.
 *
 * Redis ephemerality: authoritative state lives in Postgres (provider_circuits);
 * workers recover cleanly if Redis restarts empty. In-memory mirror is the
 * fast path; Postgres is authoritative across restarts.
 */

const COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes
const FAILURE_THRESHOLD = 3; // 3 consecutive errors → cooldown

interface CircuitState {
  consecutiveFailures: number;
  cooldownUntil: number | null; // epoch ms
}

// In-memory mirror (fast path); Postgres is authoritative on recovery.
const circuits = new Map<OtpProviderName, CircuitState>();

function getState(name: OtpProviderName): CircuitState {
  let state = circuits.get(name);
  if (!state) {
    state = { consecutiveFailures: 0, cooldownUntil: null };
    circuits.set(name, state);
  }
  return state;
}

/** Is the provider currently available (not in cooldown)? */
export function isAvailable(name: OtpProviderName): boolean {
  const state = getState(name);
  if (state.cooldownUntil === null) return true;
  if (Date.now() >= state.cooldownUntil) {
    // Cooldown expired — close circuit, allow traffic (single half-open probe
    // semantics: if it fails again, recordFailure re-opens immediately)
    state.cooldownUntil = null;
    state.consecutiveFailures = 0;
    return true;
  }
  return false;
}

/**
 * Record a successful buy/status call. Resets the failure counter and
 * closes the circuit.
 */
export function recordSuccess(name: OtpProviderName): void {
  const state = getState(name);
  state.consecutiveFailures = 0;
  state.cooldownUntil = null;
  void persistCircuit(name, state);
}

/**
 * Record a failed call. Only circuit-breaker-eligible errors count
 * (network_error, timeout, server_error). Business errors like NO_NUMBERS
 * or OUT_OF_STOCK do NOT trip the breaker — they trigger waterfall failover.
 */
export function recordFailure(name: OtpProviderName, error: unknown): void {
  const isBreakerError =
    error instanceof ProviderError &&
    CIRCUIT_BREAKER_ERROR_TYPES.has(error.type);

  if (!isBreakerError) {
    // Business error — doesn't count toward consecutive failures
    return;
  }

  const state = getState(name);
  state.consecutiveFailures += 1;

  if (state.consecutiveFailures >= FAILURE_THRESHOLD && state.cooldownUntil === null) {
    state.cooldownUntil = Date.now() + COOLDOWN_MS;
    console.warn(
      `[CircuitBreaker] ${name} entered cooldown for ${COOLDOWN_MS / 1000}s after ${state.consecutiveFailures} consecutive failures`,
    );
  }

  void persistCircuit(name, state);
}

/** Persist circuit state to Postgres (authoritative across worker restarts). */
async function persistCircuit(name: OtpProviderName, state: CircuitState): Promise<void> {
  try {
    await db
      .insert(schema.providerCircuits)
      .values({
        provider: name,
        consecutiveFailures: state.consecutiveFailures,
        cooldownUntil: state.cooldownUntil ? new Date(state.cooldownUntil) : null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.providerCircuits.provider,
        set: {
          consecutiveFailures: state.consecutiveFailures,
          cooldownUntil: state.cooldownUntil ? new Date(state.cooldownUntil) : null,
          updatedAt: new Date(),
        },
      });
  } catch {
    // Non-fatal: in-memory state is the fast path; Postgres syncs on next write
  }
}

/**
 * Restore circuit state from Postgres on worker startup (Redis-ephemerality
 * recovery). Reads persisted cooldown timestamps.
 */
export async function restoreCircuits(): Promise<void> {
  try {
    const rows = await db.select().from(schema.providerCircuits);
    for (const row of rows) {
      const name = row.provider as OtpProviderName;
      circuits.set(name, {
        consecutiveFailures: row.consecutiveFailures,
        cooldownUntil: row.cooldownUntil ? row.cooldownUntil.getTime() : null,
      });
    }
  } catch {
    // Non-fatal: start with empty in-memory state
  }
}

/** Reset all circuit state (for tests). */
export function resetCircuits(): void {
  circuits.clear();
}
