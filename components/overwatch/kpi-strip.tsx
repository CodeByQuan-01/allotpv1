"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowClockwise } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getKpi,
  isOverwatchAuthError,
  formatCount,
  formatKobo,
  type KpiData,
} from "@/lib/overwatch-client";

const REFRESH_MS = 30_000;

/**
 * Pinned KPI live strip: polls GET /api/overwatch/kpi every 30s (paused while
 * the tab is hidden), with a manual refresh button. Numbers are announced via
 * a polite live region; skeletons show on first load.
 */
export function KpiStrip() {
  const [kpi, setKpi] = useState<KpiData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const inFlight = useRef(false);

  const load = useCallback(async (manual: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (manual) setRefreshing(true);
    try {
      const data = await getKpi();
      setKpi(data);
      setError(null);
      setAuthExpired(false);
      if (manual) {
        setAnnouncement(
          `KPIs refreshed: ${formatCount(data.users.total)} users, ` +
            `${formatCount(data.otpOrders.total)} OTP orders, ` +
            `${formatCount(data.deposits.succeeded)} succeeded deposits.`,
        );
      }
    } catch (e) {
      if (isOverwatchAuthError(e)) setAuthExpired(true);
      setError(e instanceof Error ? e.message : "Failed to load KPIs");
    } finally {
      inFlight.current = false;
      setRefreshing(false);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
    const id = window.setInterval(() => {
      // Pause polling while the tab is hidden.
      if (!document.hidden) void load(false);
    }, REFRESH_MS);
    const onVisibility = () => {
      if (!document.hidden) void load(false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load]);

  if (loading) {
    return (
      <div className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto grid w-full max-w-6xl grid-cols-2 gap-2 px-4 py-2 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-14 bg-slate-800" />
          ))}
        </div>
      </div>
    );
  }

  if (authExpired || (!kpi && error)) {
    return (
      <div className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/95 px-4 py-2 backdrop-blur">
        <p className="mx-auto w-full max-w-6xl text-xs text-red-400">
          KPI strip unavailable — {error ?? "request failed"}.
        </p>
      </div>
    );
  }

  if (!kpi) return null;

  const tiles: { label: string; value: string; sub?: ReactNode }[] = [
    { label: "Users", value: formatCount(kpi.users.total) },
    {
      label: "OTP orders",
      value: formatCount(kpi.otpOrders.total),
      sub: (
        <>
          <span>{formatCount(kpi.otpOrders.pending)} pending</span>
          <span aria-hidden="true"> · </span>
          <span
            className={cn(
              kpi.otpOrders.needsReconcile > 0 && "font-medium text-amber-400",
            )}
          >
            {formatCount(kpi.otpOrders.needsReconcile)} reconcile
          </span>
        </>
      ),
    },
    {
      label: "SMM orders",
      value: formatCount(kpi.smmOrders.total),
      sub: (
        <>
          <span>{formatCount(kpi.smmOrders.active)} active</span>
          {kpi.smmOrders.needsReconcile > 0 ? (
            <>
              <span aria-hidden="true"> · </span>
              <span className="font-medium text-amber-400">
                {formatCount(kpi.smmOrders.needsReconcile)} reconcile
              </span>
            </>
          ) : null}
        </>
      ),
    },
    {
      label: "Deposits",
      value: `${formatCount(kpi.deposits.succeeded)} ok`,
      sub: <span>{formatKobo(kpi.deposits.volumeKobo)} volume</span>,
    },
    {
      label: "Failovers",
      value: formatCount(kpi.failoverEvents.count),
      sub:
        kpi.failoverEvents.count > 0 ? (
          <span className="text-amber-400">recent events</span>
        ) : undefined,
    },
  ];

  return (
    <div className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl items-stretch gap-2 px-4 py-2">
        <div
          role="status"
          aria-live="polite"
          className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5"
        >
          {tiles.map((tile) => (
            <div
              key={tile.label}
              className="rounded-md border border-slate-800/80 bg-slate-900/60 px-3 py-1.5"
            >
              <div className="text-[10px] text-slate-500">{tile.label}</div>
              <div className="font-mono text-sm font-semibold tabular-nums text-slate-100">
                {tile.value}
              </div>
              {tile.sub ? (
                <div className="font-mono text-[10px] tabular-nums text-slate-400">
                  {tile.sub}
                </div>
              ) : null}
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={refreshing}
          aria-label="Refresh KPIs now"
          className="flex shrink-0 items-center justify-center rounded-md border border-slate-800 px-2.5 text-slate-400 transition-colors hover:bg-slate-900 hover:text-slate-200 disabled:opacity-50"
        >
          <ArrowClockwise
            size={14}
            weight="bold"
            className={cn(refreshing && "animate-spin")}
          />
        </button>
      </div>
      <span className="sr-only">{announcement}</span>
    </div>
  );
}
