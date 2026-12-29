"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowClockwise, WarningDiamond } from "@phosphor-icons/react";
import { Skeleton } from "@/components/ui/skeleton";
import { Panel, PanelHeader } from "@/components/overwatch/panel";
import { AuthExpiredNotice } from "@/components/overwatch/auth-expired-notice";
import {
  getSolvency,
  isOverwatchAuthError,
  formatKobo,
  formatUsdCents,
  formatAge,
  type SolvencyData,
} from "@/lib/overwatch-client";

function isNegativeKobo(kobo: string): boolean {
  try {
    return BigInt(kobo.trim()) < 0n;
  } catch {
    return false;
  }
}

/**
 * Solvency & Runway: user liability vs upstream float vs realized withdrawable
 * net profit, plus the owner withdrawal invariant warning.
 */
export function SolvencyCard() {
  const [data, setData] = useState<SolvencyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  const inFlight = useRef(false);

  const load = useCallback(async (manual: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (manual) setRefreshing(true);
    try {
      setData(await getSolvency());
      setError(null);
      setAuthExpired(false);
    } catch (e) {
      if (isOverwatchAuthError(e)) setAuthExpired(true);
      setError(e instanceof Error ? e.message : "Failed to load solvency");
    } finally {
      inFlight.current = false;
      setRefreshing(false);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  if (loading) {
    return (
      <div className="grid gap-4 lg:grid-cols-3" aria-busy="true">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-56 bg-slate-800" />
        ))}
      </div>
    );
  }

  if (authExpired) return <AuthExpiredNotice />;

  if (error && !data) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-red-400">Could not load solvency: {error}</p>
        <button
          type="button"
          onClick={() => void load(true)}
          className="rounded-full border border-slate-700 px-4 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!data) return null;

  const {
    userLiability,
    upstreamProviderFloat,
    realizedWithdrawableNetProfit: np,
    withdrawalInvariant,
  } = data;

  const money =
    "font-mono text-sm font-semibold tabular-nums text-slate-100";

  return (
    <div className="space-y-4">
      {/* Withdrawal invariant warning */}
      <div
        role="alert"
        className="flex items-start gap-3 rounded-lg border border-amber-700/60 bg-amber-950/40 px-4 py-3"
      >
        <WarningDiamond
          size={20}
          weight="duotone"
          className="mt-0.5 shrink-0 text-amber-400"
        />
        <div className="text-sm text-amber-200">
          <span className="font-semibold">Do not withdraw below </span>
          <span className={`${money} text-amber-300`}>
            {formatKobo(withdrawalInvariant.doNotWithdrawBelowKobo)}
          </span>
          <span className="font-semibold">
            {" "}
            (unspent customer wallet balances)
          </span>
        </div>
      </div>

      {error ? (
        <p className="text-xs text-red-400">
          Refresh failed: {error} — showing last known values.
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* User liability */}
        <Panel>
          <PanelHeader title="User liability" />
          <dl className="space-y-3 p-4">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-xs text-slate-400">Total owed</dt>
              <dd className={money}>{formatKobo(userLiability.totalKobo)}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-xs text-slate-400">Available</dt>
              <dd className={money}>{formatKobo(userLiability.availableKobo)}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-xs text-slate-400">Held (in-flight)</dt>
              <dd className={money}>{formatKobo(userLiability.heldKobo)}</dd>
            </div>
            <p className="border-t border-slate-800 pt-3 text-[11px] text-slate-500">
              Sum of all customer wallet balances — this money is not ours.
            </p>
          </dl>
        </Panel>

        {/* Upstream provider float */}
        <Panel>
          <PanelHeader
            title="Upstream provider float"
            action={
              <span className="font-mono text-xs font-semibold tabular-nums text-emerald-400">
                {formatUsdCents(upstreamProviderFloat.totalUsdCents)}
              </span>
            }
          />
          <ul className="divide-y divide-slate-800/70">
            {upstreamProviderFloat.byProvider.length === 0 ? (
              <li className="px-4 py-3 text-xs text-slate-500">
                No provider balances recorded yet.
              </li>
            ) : (
              upstreamProviderFloat.byProvider.map((row) => (
                <li
                  key={row.provider}
                  className="flex items-center justify-between gap-3 px-4 py-2.5"
                >
                  <span className="font-mono text-xs text-slate-300">
                    {row.provider}
                  </span>
                  <span className="text-right">
                    <span className={`${money} block text-xs`}>
                      {formatUsdCents(row.usdCents)}
                    </span>
                    <span
                      className="block text-[10px] text-slate-500"
                      title={row.fetchedAt}
                    >
                      {formatAge(row.fetchedAt)}
                    </span>
                  </span>
                </li>
              ))
            )}
          </ul>
        </Panel>

        {/* Realized withdrawable net profit */}
        <Panel>
          <PanelHeader title="Realized withdrawable net profit" />
          <dl className="space-y-2.5 p-4 text-xs">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">Captured orders</dt>
              <dd className={`${money} text-xs`}>
                {formatKobo(np.capturedOrdersKobo)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">− Landed cost (COGS)</dt>
              <dd className={`${money} text-xs text-red-300`}>
                −{formatKobo(np.landedCostKobo)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">− Refunds issued</dt>
              <dd className={`${money} text-xs text-red-300`}>
                −{formatKobo(np.refundsKobo)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-400">− Payout & infra costs</dt>
              <dd className={`${money} text-xs text-red-300`}>
                −{formatKobo(np.payoutAndInfraCostsKobo)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 border-t border-slate-800 pt-3">
              <dt className="font-semibold text-slate-200">= Net</dt>
              <dd
                className={`${money} ${
                  isNegativeKobo(np.netKobo) ? "text-red-400" : "text-emerald-400"
                }`}
              >
                {formatKobo(np.netKobo)}
              </dd>
            </div>
            <p className="border-t border-slate-800 pt-3 text-[11px] text-slate-500">
              Gateway fees are customer-borne and do not reduce this figure.
            </p>
          </dl>
        </Panel>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={refreshing}
          className="flex items-center gap-1.5 rounded-full border border-slate-700 px-4 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
        >
          <ArrowClockwise
            size={13}
            weight="bold"
            className={refreshing ? "animate-spin" : undefined}
          />
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
        <span role="status" aria-live="polite" className="sr-only">
          {refreshing ? "Refreshing solvency data" : ""}
        </span>
      </div>
    </div>
  );
}
