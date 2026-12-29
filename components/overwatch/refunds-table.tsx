"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, MagnifyingGlass } from "@phosphor-icons/react";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Panel } from "@/components/overwatch/panel";
import { AuthExpiredNotice } from "@/components/overwatch/auth-expired-notice";
import { StatusBadge } from "@/components/overwatch/status-badge";
import {
  getRefunds,
  refundsCsvUrl,
  isOverwatchAuthError,
  formatKobo,
  formatAge,
  formatTimestamp,
  formatCount,
  type RefundsData,
  type RefundFilters,
} from "@/lib/overwatch-client";

const DEFAULT_FILTERS: Required<Pick<RefundFilters, "type" | "limit">> &
  RefundFilters = { type: "all", limit: 200 };

const fieldClass =
  "h-8 rounded-md border border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-100 outline-none focus-visible:border-sky-600 focus-visible:ring-1 focus-visible:ring-sky-600/40 placeholder:text-slate-500 [color-scheme:dark]";

/**
 * Refunds & Failed Orders: filter form (explicit Apply — no auto-submit),
 * CSV export, and a semantic results table.
 */
export function RefundsTable() {
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState("200");

  const [data, setData] = useState<RefundsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  const inFlight = useRef(false);

  const appliedFilters = useRef<RefundFilters>({ ...DEFAULT_FILTERS });

  const fetchRefunds = useCallback(async (filters: RefundFilters) => {
    if (inFlight.current) return;
    inFlight.current = true;
    appliedFilters.current = filters;
    setLoading(true);
    try {
      setData(await getRefunds(filters));
      setError(null);
      setAuthExpired(false);
    } catch (e) {
      if (isOverwatchAuthError(e)) setAuthExpired(true);
      setError(e instanceof Error ? e.message : "Failed to load refunds");
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, []);

  // Initial load with defaults.
  useEffect(() => {
    void fetchRefunds({ ...DEFAULT_FILTERS });
  }, [fetchRefunds]);

  function currentFilters(): RefundFilters {
    const parsedLimit = Number.parseInt(limit, 10);
    return {
      type,
      status,
      from: from || undefined,
      to: to || undefined,
      limit:
        Number.isFinite(parsedLimit) && parsedLimit > 0
          ? Math.min(parsedLimit, 1000)
          : undefined,
    };
  }

  function onApply() {
    void fetchRefunds(currentFilters());
  }

  const csvUrl = refundsCsvUrl({ ...appliedFilters.current });

  if (authExpired) return <AuthExpiredNotice />;

  return (
    <div className="space-y-4">
      {/* Filter form — explicit Apply, no auto-submit on change */}
      <Panel className="p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onApply();
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="space-y-1">
            <label htmlFor="refunds-type" className="block text-[11px] text-slate-400">
              Type
            </label>
            <select
              id="refunds-type"
              value={type}
              onChange={(e) => setType(e.target.value)}
              className={fieldClass}
            >
              <option value="all">All</option>
              <option value="otp">OTP</option>
              <option value="smm">SMM</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="refunds-status" className="block text-[11px] text-slate-400">
              Status
            </label>
            <input
              id="refunds-status"
              type="text"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              placeholder="comma-separated"
              className={cn(fieldClass, "w-44")}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="refunds-from" className="block text-[11px] text-slate-400">
              From
            </label>
            <input
              id="refunds-from"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className={fieldClass}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="refunds-to" className="block text-[11px] text-slate-400">
              To
            </label>
            <input
              id="refunds-to"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className={fieldClass}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="refunds-limit" className="block text-[11px] text-slate-400">
              Limit
            </label>
            <input
              id="refunds-limit"
              type="number"
              min={1}
              max={1000}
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
          <a
            href={csvUrl}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              "gap-1.5 rounded-full border-slate-700 bg-transparent px-4 text-xs text-slate-200 hover:bg-slate-800",
            )}
          >
            <Download size={13} weight="bold" />
            Export CSV
          </a>
        </form>
        <p className="mt-2 text-[11px] text-slate-500">
          Changes apply only when you press Apply. CSV export uses the filters
          from the last applied query.
        </p>
      </Panel>

      {error ? (
        <p className="text-sm text-red-400" role="alert">
          Could not load refunds: {error}
        </p>
      ) : null}

      {/* Results */}
      <Panel>
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-100">
            Refunds & failed orders
          </h2>
          <span
            role="status"
            aria-live="polite"
            className="font-mono text-xs tabular-nums text-slate-400"
          >
            {loading ? "Loading…" : data ? `${formatCount(data.count)} rows` : ""}
          </span>
        </div>

        {loading ? (
          <div className="space-y-2 p-4" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-8 bg-slate-800" />
            ))}
          </div>
        ) : !data || data.rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-slate-500">
            No refunds or failed orders match these filters.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-left text-[11px] text-slate-400">
                  <th scope="col" className="px-3 py-2 font-medium">Order</th>
                  <th scope="col" className="px-3 py-2 font-medium">Type</th>
                  <th scope="col" className="px-3 py-2 font-medium">Status</th>
                  <th scope="col" className="px-3 py-2 font-medium">Provider</th>
                  <th scope="col" className="px-3 py-2 font-medium">Reason</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Charged</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Refunded</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Landed</th>
                  <th scope="col" className="px-3 py-2 font-medium">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {data.rows.map((row) => (
                  <tr key={`${row.type}-${row.orderId}`} className="hover:bg-slate-900/60">
                    <td className="max-w-40 px-3 py-2">
                      <span
                        className="block truncate font-mono text-slate-300"
                        title={row.orderId}
                      >
                        {row.orderId}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={row.type} />
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-300">
                      {row.provider ?? "—"}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-400">
                      {row.reasonCode ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-200">
                      {formatKobo(row.chargedKobo)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-200">
                      {formatKobo(row.refundedKobo)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-400">
                      {formatKobo(row.landedCostKobo)}
                    </td>
                    <td
                      className="px-3 py-2 whitespace-nowrap text-slate-400"
                      title={formatTimestamp(row.createdAt)}
                    >
                      {formatAge(row.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
