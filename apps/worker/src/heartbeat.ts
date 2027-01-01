import { db, schema } from "@allotp/db";
import { sql } from "drizzle-orm";

/**
 * Worker liveness heartbeats (migration 0015, `worker_heartbeats`).
 *
 * Two complementary mechanisms:
 *
 * 1. `recordHeartbeat` — UPSERTs one row per loop after each run settles.
 *    WRITE-THROTTLED: fast-ticking loops (5s/10s/30s) would otherwise hammer
 *    the table, so a DB write is skipped when the last write for the same
 *    loop was <30s ago AND the status is unchanged. A status flip (ok→error
 *    or error→ok) ALWAYS writes immediately — the Overwatch health route
 *    must see failures without delay. `runCount` therefore counts recorded
 *    writes, not raw ticks.
 *
 * 2. `pingHeartbeatUrls` — fire-and-forget GETs to external dead-man
 *    switches (healthchecks.io / Uptime Kuma push monitors) configured via
 *    the HEARTBEAT_PINGS env (`"loop=url,loop=url"`). The monitor alerts on
 *    the ABSENCE of pings, so only healthy (ok) runs ping: a loop that is
 *    erroring persistently goes silent and pages, while the DB heartbeat
 *    still records lastStatus='error' for the internal view. Pings are
 *    throttled to the same 30s-per-loop window as DB writes. A ping failure
 *    is logged (console.warn) and NEVER affects the worker flow.
 *
 * Both helpers are pure per-loop utilities — the wiring (which run wrapper
 * calls them, and with what ok/error) lives in each loop's start*Worker.
 */

/** Minimum gap between DB heartbeat writes per loop (status flips exempt). */
const THROTTLE_MS = 30_000;

/** Per-loop last heartbeat write: timestamp + status (throttle state). */
type LastWrite = { atMs: number; status: "ok" | "error" };
const lastWrites = new Map<string, LastWrite>();

/** Per-loop last successful ping dispatch (external ping throttle state). */
const lastPings = new Map<string, number>();

function errorMessage(error: unknown): string | null {
  if (error === undefined || error === null) return null;
  const message =
    error instanceof Error ? error.message || error.name : String(error);
  // Truncated to 500 chars — last_error is telemetry, never secrets.
  return message.slice(0, 500);
}

/**
 * Record one loop heartbeat. Never throws to callers — a heartbeat is
 * best-effort telemetry and must not break the loop that reports it.
 */
export async function recordHeartbeat(
  loop: string,
  result: { ok: boolean; error?: unknown },
): Promise<void> {
  try {
    const status = result.ok ? "ok" : "error";
    const nowMs = Date.now();
    const prev = lastWrites.get(loop);
    // Write-throttle: skip when the last write was <30s ago AND the status is
    // unchanged. A status flip always writes (immediate error visibility).
    if (prev && nowMs - prev.atMs < THROTTLE_MS && prev.status === status) {
      return;
    }
    lastWrites.set(loop, { atMs: nowMs, status });

    const now = new Date();
    await db
      .insert(schema.workerHeartbeats)
      .values({
        loop,
        lastRunAt: now,
        lastStatus: status,
        lastError: result.ok ? null : errorMessage(result.error),
        runCount: 1n,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: schema.workerHeartbeats.loop,
        set: {
          lastRunAt: now,
          lastStatus: status,
          lastError: result.ok ? null : errorMessage(result.error),
          runCount: sql`${schema.workerHeartbeats.runCount} + 1`,
          updatedAt: now,
        },
      });
  } catch (error) {
    console.error(`[heartbeat] failed to record heartbeat for ${loop}:`, error);
  }
}

/** External ping timeout (healthchecks.io / Uptime Kuma respond instantly). */
const PING_TIMEOUT_MS = 5_000;

/**
 * Parsed HEARTBEAT_PINGS env: loop → push URLs. Cached after first parse
 * (env is fixed for the process lifetime). `null` = unset/unusable → no pings.
 */
let cachedPings: Map<string, string[]> | null | undefined;
let pingWarned = false;

function parseHeartbeatPings(): Map<string, string[]> | null {
  const raw = process.env.HEARTBEAT_PINGS;
  if (!raw || !raw.trim()) return null; // unset → silent no-op (no warning)

  const map = new Map<string, string[]>();
  for (const pair of raw.split(",")) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    // Split on the FIRST '=' only — URLs may contain '=' in query strings.
    const eq = trimmed.indexOf("=");
    const loop = eq === -1 ? "" : trimmed.slice(0, eq).trim();
    const url = eq === -1 ? "" : trimmed.slice(eq + 1).trim();
    if (!loop || !url || !/^https?:\/\//i.test(url)) {
      if (!pingWarned) {
        pingWarned = true;
        console.warn(
          `[heartbeat] HEARTBEAT_PINGS contains an invalid entry (${trimmed}) — external pings disabled until restart`,
        );
      }
      return null;
    }
    const list = map.get(loop) ?? [];
    list.push(url);
    map.set(loop, list);
  }
  return map.size > 0 ? map : null;
}

function getPings(): Map<string, string[]> | null {
  if (cachedPings === undefined) cachedPings = parseHeartbeatPings();
  return cachedPings;
}

function firePing(loop: string, url: string): void {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
  void fetch(url, { signal: controller.signal })
    .catch((error: unknown) => {
      const message =
        error instanceof Error ? error.message : String(error);
      console.warn(
        `[heartbeat] ping failed for ${loop} (${url}): ${message}`,
      );
    })
    .finally(() => clearTimeout(timer));
}

/**
 * Dispatch external liveness pings for one loop run. Fire-and-forget: never
 * throws, never blocks the caller. Pings only on healthy (ok) runs — a loop
 * stuck in error goes silent, which is what dead-man monitors alert on.
 */
export function pingHeartbeatUrls(loop: string, ok: boolean): void {
  try {
    if (!ok) return;
    const pings = getPings();
    if (!pings) return;
    const urls = pings.get(loop);
    if (!urls || urls.length === 0) return;

    // Same 30s-per-loop throttle window as DB writes, so a 5s tick loop
    // pings external monitors at most ~2/min.
    const nowMs = Date.now();
    const prev = lastPings.get(loop);
    if (prev !== undefined && nowMs - prev < THROTTLE_MS) return;
    lastPings.set(loop, nowMs);

    for (const url of urls) firePing(loop, url);
  } catch (error) {
    console.warn(
      `[heartbeat] ping dispatch failed for ${loop}:`,
      error instanceof Error ? error.message : error,
    );
  }
}