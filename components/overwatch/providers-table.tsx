"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowClockwise, CircleNotch, WarningDiamond } from "@phosphor-icons/react";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { Panel } from "@/components/overwatch/panel";
import { AuthExpiredNotice } from "@/components/overwatch/auth-expired-notice";
import { StatusBadge } from "@/components/overwatch/status-badge";
import {
  getProviders,
  patchProviders,
  isOverwatchAuthError,
  formatProviderBalance,
  formatAge,
  formatTimestamp,
  type ProviderRow,
} from "@/lib/overwatch-client";

const MODE_OPTIONS = [
  { value: "env", label: "env (follow)" },
  { value: "mock", label: "mock" },
  { value: "live_test", label: "live_test" },
  { value: "live", label: "live" },
] as const;

/**
 * Provider Toggles: one row per upstream provider with an enabled switch and
 * a mode override select. PATCHes are optimistic and revert on error, with a
 * row-level spinner and polite announcements.
 */
export function ProvidersTable() {
  const [providers, setProviders] = useState<ProviderRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const data = await getProviders();
      setProviders(data.providers);
      setError(null);
      setAuthExpired(false);
    } catch (e) {
      if (isOverwatchAuthError(e)) setAuthExpired(true);
      setError(e instanceof Error ? e.message : "Failed to load providers");
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function patch(
    name: string,
    body: { is_enabled?: boolean; mode_override?: string | null },
    optimistic: (prev: ProviderRow[]) => ProviderRow[],
    successMessage: string,
  ) {
    const prev = providers;
    if (!prev) return;
    // Optimistic update.
    setProviders(optimistic(prev));
    setPending(name);
    try {
      const result = await patchProviders({ provider: name, ...body });
      // Reconcile with the server's authoritative values.
      setProviders((cur) =>
        cur
          ? cur.map((p) =>
              p.provider === result.provider
                ? {
                    ...p,
                    isEnabled: result.isEnabled,
                    modeOverride: result.modeOverride,
                    effectiveMode: result.effectiveMode,
                  }
                : p,
            )
          : cur,
      );
      setAnnounce(successMessage);
    } catch (e) {
      // Revert on error.
      setProviders(prev);
      if (isOverwatchAuthError(e)) setAuthExpired(true);
      setAnnounce(
        `Update failed for ${name}: ${e instanceof Error ? e.message : "unknown error"}`,
      );
    } finally {
      setPending(null);
    }
  }

  function onToggleEnabled(row: ProviderRow, checked: boolean) {
    void patch(
      row.provider,
      { is_enabled: checked },
      (prev) =>
        prev.map((p) =>
          p.provider === row.provider ? { ...p, isEnabled: checked } : p,
        ),
      `${row.provider} ${checked ? "enabled" : "disabled"}.`,
    );
  }

  function onModeChange(row: ProviderRow, value: string) {
    const modeOverride = value === "env" ? null : value;
    void patch(
      row.provider,
      { mode_override: modeOverride },
      (prev) =>
        prev.map((p) =>
          p.provider === row.provider ? { ...p, modeOverride } : p,
        ),
      `${row.provider} mode set to ${value}.`,
    );
  }

  if (authExpired) return <AuthExpiredNotice />;

  if (loading) {
    return (
      <div className="space-y-2" aria-busy="true">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-14 bg-slate-800" />
        ))}
      </div>
    );
  }

  if (error && !providers) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-red-400">Could not load providers: {error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-full border border-slate-700 px-4 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!providers) return null;

  return (
    <div className="space-y-4">
      {error ? (
        <p className="text-xs text-red-400" role="alert">
          Refresh failed: {error} — showing last known state.
        </p>
      ) : null}

      <Panel>
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-100">
            Upstream providers
          </h2>
          <button
            type="button"
            onClick={() => void load()}
            className="flex items-center gap-1.5 rounded-full border border-slate-700 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <ArrowClockwise size={12} weight="bold" />
            Refresh
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-left text-[11px] text-slate-400">
                <th scope="col" className="px-3 py-2 font-medium">Provider</th>
                <th scope="col" className="px-3 py-2 font-medium">Enabled</th>
                <th scope="col" className="px-3 py-2 font-medium">Mode override</th>
                <th scope="col" className="px-3 py-2 font-medium">Effective</th>
                <th scope="col" className="px-3 py-2 font-medium">Circuit</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {providers.map((row) => {
                const isPending = pending === row.provider;
                return (
                  <tr key={row.provider} className="hover:bg-slate-900/60">
                    <td className="px-3 py-3">
                      <span className="flex items-center gap-2 font-mono text-slate-200">
                        {row.provider}
                        {isPending ? (
                          <CircleNotch
                            size={13}
                            weight="bold"
                            className="animate-spin text-sky-400"
                            aria-label={`Saving ${row.provider}`}
                          />
                        ) : null}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <Switch
                        checked={row.isEnabled}
                        onCheckedChange={(checked: boolean) =>
                          onToggleEnabled(row, checked)
                        }
                        disabled={isPending}
                        aria-label={`Enable ${row.provider}`}
                        className="data-checked:bg-emerald-500"
                      />
                    </td>
                    <td className="px-3 py-3">
                      <Select
                        value={row.modeOverride ?? "env"}
                        onValueChange={(value) =>
                          onModeChange(row, String(value ?? "env"))
                        }
                        items={MODE_OPTIONS.map((o) => ({
                          label: o.label,
                          value: o.value,
                        }))}
                      >
                        <SelectTrigger
                          size="sm"
                          disabled={isPending}
                          aria-label={`Mode override for ${row.provider}`}
                          className="w-32 border-slate-700 bg-slate-900 text-slate-200"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {MODE_OPTIONS.map((o) => (
                            <SelectItem key={o.value} value={o.value}>
                              {o.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge status={row.effectiveMode} />
                      <span className="ml-2 text-[10px] text-slate-500">
                        env: {row.envMode}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      {row.inCooldown ? (
                        <span className="inline-flex items-center gap-1 rounded bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-400 ring-1 ring-red-500/30 ring-inset">
                          <WarningDiamond size={12} weight="duotone" />
                          COOLDOWN
                          <span
                            className="font-normal"
                            title={formatTimestamp(row.cooldownUntil)}
                          >
                            {" "}
                            until {formatTimestamp(row.cooldownUntil)}
                          </span>
                        </span>
                      ) : row.consecutiveFailures > 0 ? (
                        <span className="rounded bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-400 ring-1 ring-amber-500/30 ring-inset">
                          {row.consecutiveFailures} consecutive failures
                        </span>
                      ) : (
                        <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400 ring-1 ring-emerald-500/30 ring-inset">
                          OK
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right">
                      {row.balance ? (
                        <>
                          <span className="font-mono tabular-nums text-slate-200">
                            {formatProviderBalance(
                              row.provider,
                              row.balance.balanceMinor,
                              row.balance.currency,
                            )}
                          </span>
                          <span
                            className="ml-2 text-[10px] text-slate-500"
                            title={row.balance.fetchedAt}
                          >
                            {formatAge(row.balance.fetchedAt)}
                          </span>
                          {row.balance.stale ? (
                            <span className="ml-2 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-400 ring-1 ring-amber-500/30 ring-inset">
                              stale &gt;30m
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className={cn("px-4 py-2 text-[11px] text-slate-500")}>
          Mode override "env" sends mode_override = null (follows deployment
          env). SMM balances (jap, morethanpanel) are micro-USD, ÷10,000 for
          cents.
        </p>
      </Panel>

      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>
    </div>
  );
}
