"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowClockwise,
  CaretLeft,
  CaretRight,
  MagnifyingGlass,
} from "@phosphor-icons/react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Panel } from "@/components/overwatch/panel";
import { AuthExpiredNotice } from "@/components/overwatch/auth-expired-notice";
import { StatusBadge } from "@/components/overwatch/status-badge";
import {
  getAudit,
  isOverwatchAuthError,
  formatAge,
  formatTimestamp,
  formatCount,
  PROVIDER_NAMES,
  type AuditData,
} from "@/lib/overwatch-client";

const fieldClass =
  "h-8 rounded-md border border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-100 outline-none focus-visible:border-sky-600 focus-visible:ring-1 focus-visible:ring-sky-600/40 placeholder:text-slate-500 [color-scheme:dark]";

const DEFAULT_LIMIT = 100;

function detailToString(detail: unknown): string {
  if (detail === null || detail === undefined) return "";
  if (typeof detail === "string") return detail;
  try {
    return JSON.stringify(detail);
  } catch {
    return String(detail);
  }
}

/**
 * Audit Log: failover / reconciliation events with filters and
 * prev/next pagination driven by total/limit/offset.
 */
export function AuditTable() {
  const [provider, setProvider] = useState("all");
  const [reason, setReason] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(String(DEFAULT_LIMIT));

  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<AuditData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  const inFlight = useRef(false);

  // Applied filters + applied limit (pagination pages within the applied set).
  const applied = useRef({
    provider: "all",
    reason: "",
    from: "",
    to: "",
    limit: DEFAULT_LIMIT,
  });

  const fetchAudit = useCallback(
    async (nextOffset: number) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setLoading(true);
      try {
        setData(
          await getAudit({
            provider: applied.current.provider,
            reason: applied.current.reason,
            from: applied.current.from || undefined,
            to: applied.current.to || undefined,
            limit: applied.current.limit,
            offset: nextOffset,
          }),
        );
        setError(null);
        setAuthExpired(false);
        setOffset(nextOffset);
      } catch (e) {
        if (isOverwatchAuthError(e)) setAuthExpired(true);
        setError(e instanceof Error ? e.message : "Failed to load audit log");
      } finally {
        inFlight.current = false;
        setLoading(false);
      }
    },
    [],
  );

  // Initial load.
  useEffect(() => {
    void fetchAudit(0);
  }, [fetchAudit]);

  function onApply() {
    const parsedLimit = Number.parseInt(limit, 10);
    applied.current = {
      provider,
      reason,
      from,
      to,
      limit:
        Number.isFinite(parsedLimit) && parsedLimit > 0
          ? Math.min(parsedLimit, 500)
          : DEFAULT_LIMIT,
    };
    void fetchAudit(0);
  }

  function onPage(delta: number) {
    const next = offset + delta * (data?.limit ?? applied.current.limit);
    if (next < 0) return;
    void fetchAudit(next);
  }

  if (authExpired) return <AuthExpiredNotice />;

  const total = data?.total ?? 0;
  const pageLimit = data?.limit ?? applied.current.limit;
  const pageOffset = data?.offset ?? offset;
  const canPrev = pageOffset > 0;
  const canNext = pageOffset + pageLimit < total;
  const rangeStart = total === 0 ? 0 : pageOffset + 1;
  const rangeEnd = Math.min(pageOffset + (data?.events.length ?? 0), total);

  return (
    <div className="space-y-4">
      {/* Filter form — explicit Apply */}
      <Panel className="p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onApply();
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="space-y-1">
            <label htmlFor="audit-provider" className="block text-[11px] text-slate-400">
              Provider
            </label>
            <select
              id="audit-provider"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className={fieldClass}
            >
              <option value="all">All</option>
              {PROVIDER_NAMES.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="audit-reason" className="block text-[11px] text-slate-400">
              Reason
            </label>
            <input
              id="audit-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. insufficient_balance"
              className={cn(fieldClass, "w-48 font-mono")}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="audit-from" className="block text-[11px] text-slate-400">
              From
            </label>
            <input
              id="audit-from"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className={fieldClass}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="audit-to" className="block text-[11px] text-slate-400">
              To
            </label>
            <input
              id="audit-to"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className={fieldClass}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="audit-limit" className="block text-[11px] text-slate-400">
              Limit
            </label>
            <input
              id="audit-limit"
              type="number"
              min={1}
              max={500}
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              className={cn(fieldClass, "w-20")}
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="flex items-center gap-1.5 rounded-full bg-sky-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
          >
            <MagnifyingGlass size={13} weight="bold" />
            Apply
          </button>
        </form>
        <p className="mt-2 text-[11px] text-slate-500">
          Changes apply only when you press Apply (pagination resets to the
          first page).
        </p>
      </Panel>

      {error ? (
        <p className="text-sm text-red-400" role="alert">
          Could not load audit log: {error}
        </p>
      ) : null}

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-100">Failover events</h2>
          <div className="flex items-center gap-3">
            <span
              role="status"
              aria-live="polite"
              className="font-mono text-xs tabular-nums text-slate-400"
            >
              {loading
                ? "Loading…"
                : total > 0
                  ? `${formatCount(rangeStart)}–${formatCount(rangeEnd)} of ${formatCount(total)}`
                  : "0 events"}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onPage(-1)}
                disabled={loading || !canPrev}
                aria-label="Previous page"
                className="rounded-md border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
              >
                <CaretLeft size={12} weight="bold" />
              </button>
              <button
                type="button"
                onClick={() => onPage(1)}
                disabled={loading || !canNext}
                aria-label="Next page"
                className="rounded-md border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
              >
                <CaretRight size={12} weight="bold" />
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2 p-4" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-8 bg-slate-800" />
            ))}
          </div>
        ) : !data || data.events.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-slate-500">
            No audit events match these filters.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-left text-[11px] text-slate-400">
                  <th scope="col" className="px-3 py-2 font-medium">When</th>
                  <th scope="col" className="px-3 py-2 font-medium">Order</th>
                  <th scope="col" className="px-3 py-2 font-medium">Route</th>
                  <th scope="col" className="px-3 py-2 font-medium">Reason</th>
                  <th scope="col" className="px-3 py-2 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {data.events.map((event) => {
                  const detail = detailToString(event.detail);
                  return (
                    <tr key={event.id} className="hover:bg-slate-900/60">
                      <td
                        className="px-3 py-2 whitespace-nowrap text-slate-400"
                        title={formatTimestamp(event.createdAt)}
                      >
                        {formatAge(event.createdAt)}
                      </td>
                      <td className="max-w-40 px-3 py-2">
                        <span
                          className="block truncate font-mono text-slate-300"
                          title={event.orderId}
                        >
                          {event.orderId}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono whitespace-nowrap text-slate-300">
                        {event.fromProvider}
                        <span className="mx-1.5 text-slate-500" aria-hidden="true">
                          →
                        </span>
                        <span className="sr-only">to</span>
                        {event.toProvider}
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge status={event.reason} />
                      </td>
                      <td className="max-w-64 px-3 py-2">
                        {detail ? (
                          <span
                            className="block truncate text-slate-400"
                            title={detail}
                          >
                            {detail}
                          </span>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="flex items-center gap-1.5 px-4 py-2 text-[11px] text-slate-500">
          <ArrowClockwise size={11} weight="bold" />
          Every pre-dispatch waterfall hop is recorded here (insufficient
          balance, circuit breaker, stale balance, refusals).
        </p>
      </Panel>
    </div>
  );
}