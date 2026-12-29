"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowClockwise, WarningDiamond } from "@phosphor-icons/react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Panel, PanelHeader } from "@/components/overwatch/panel";
import { AuthExpiredNotice } from "@/components/overwatch/auth-expired-notice";
import { StatusBadge } from "@/components/overwatch/status-badge";
import {
  getFx,
  patchFx,
  isOverwatchAuthError,
  formatKobo,
  formatMicroNgn,
  microNgnToNgnParts,
  ngnToMicroNgn,
  formatAge,
  formatTimestamp,
  formatCount,
  type FxData,
} from "@/lib/overwatch-client";

const fieldClass =
  "h-8 w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-100 outline-none focus-visible:border-sky-600 focus-visible:ring-1 focus-visible:ring-sky-600/40 placeholder:text-slate-500 aria-invalid:border-red-600 aria-invalid:ring-1 aria-invalid:ring-red-600/40 [color-scheme:dark]";

interface FormErrors {
  spread?: string;
  baseRate?: string;
  override?: string;
}

/** Read a decimal ₦/$ rate string, validate, and return micro-NGN string. */
function validateRate(value: string, label: string): { micro: string } | { error: string } {
  const trimmed = value.trim();
  if (!trimmed) return { error: `${label} is required` };
  if (!/^\d+(\.\d{1,6})?$/.test(trimmed)) {
    return { error: `${label} must be a positive decimal (up to 6 dp)` };
  }
  const micro = ngnToMicroNgn(trimmed);
  if (micro === null || BigInt(micro) <= 0n) {
    return { error: `${label} must be greater than zero` };
  }
  return { micro };
}

/**
 * FX & Repricing: live rate readout, PATCH edit form (spread / base / manual
 * override), retail preview calculator, and read-only pricing tiers.
 */
export function FxPanel() {
  const [data, setData] = useState<FxData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const inFlight = useRef(false);

  // Edit form state (strings — converted to micro BigInt strings on submit).
  const [spreadBps, setSpreadBps] = useState("");
  const [baseRate, setBaseRate] = useState("");
  const [override, setOverride] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const [touched, setTouched] = useState<Record<keyof FormErrors, boolean>>({
    spread: false,
    baseRate: false,
    override: false,
  });
  const [submitting, setSubmitting] = useState(false);
  const [announce, setAnnounce] = useState("");

  const load = useCallback(async (manual: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (manual) setRefreshing(true);
    try {
      const fx = await getFx();
      setData(fx);
      setError(null);
      setAuthExpired(false);
      // Seed the form from the server readout (only while untouched).
      setSpreadBps(String(fx.fx.spreadBps));
      const base = microNgnToNgnParts(fx.fx.baseRateMicroNgN);
      if (base) setBaseRate(base.frac ? `${base.naira}.${base.frac}` : base.naira);
      const ov = fx.fx.manualOverrideMicroNgN
        ? microNgnToNgnParts(fx.fx.manualOverrideMicroNgN)
        : null;
      if (ov) setOverride(ov.frac ? `${ov.naira}.${ov.frac}` : ov.naira);
      else setOverride("");
    } catch (e) {
      if (isOverwatchAuthError(e)) setAuthExpired(true);
      setError(e instanceof Error ? e.message : "Failed to load FX");
    } finally {
      inFlight.current = false;
      setRefreshing(false);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  function validateAll(): FormErrors {
    const next: FormErrors = {};
    const spreadTrimmed = spreadBps.trim();
    if (!/^\d+$/.test(spreadTrimmed)) {
      next.spread = "Spread must be a whole number (bps)";
    } else {
      const n = Number.parseInt(spreadTrimmed, 10);
      if (n < 0 || n > 10000) next.spread = "Spread must be between 0 and 10000 bps";
    }
    const base = validateRate(baseRate, "Base rate");
    if ("error" in base) next.baseRate = base.error;
    if (override.trim()) {
      const ov = validateRate(override, "Override");
      if ("error" in ov) next.override = ov.error;
    }
    return next;
  }

  function blurField(field: keyof FormErrors) {
    setTouched((t) => ({ ...t, [field]: true }));
    setErrors(validateAll());
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const next = validateAll();
    setErrors(next);
    setTouched({ spread: true, baseRate: true, override: true });
    if (Object.keys(next).length > 0 || submitting) return;

    const baseMicro = ngnToMicroNgn(baseRate.trim());
    const overrideMicro = override.trim() ? ngnToMicroNgn(override.trim()) : null;
    if (baseMicro === null) return;

    setSubmitting(true);
    try {
      const result = await patchFx({
        spread_bps: Number.parseInt(spreadBps.trim(), 10),
        base_rate_micro_ngn: baseMicro,
        manual_override_micro_ngn: overrideMicro,
      });
      setAnnounce(
        `FX updated. Effective rate ${formatMicroNgn(result.effectiveFxMicroNgN)} per $1.`,
      );
      await load(false);
    } catch (err) {
      if (isOverwatchAuthError(err)) setAuthExpired(true);
      setAnnounce(
        `FX update failed: ${err instanceof Error ? err.message : "unknown error"}`,
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-32 bg-slate-800" />
        <Skeleton className="h-48 bg-slate-800" />
        <Skeleton className="h-48 bg-slate-800" />
      </div>
    );
  }

  if (authExpired) return <AuthExpiredNotice />;

  if (error && !data) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-red-400">Could not load FX: {error}</p>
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

  const { fx, pricingTiers, previewCalculator } = data;
  const effective = formatMicroNgn(fx.effectiveFxMicroNgN);

  return (
    <div className="space-y-4">
      {/* (a) Current FX readout */}
      <Panel>
        <PanelHeader
          title="Current rate"
          action={
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={refreshing}
              className="flex items-center gap-1.5 rounded-full border border-slate-700 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
            >
              <ArrowClockwise
                size={12}
                weight="bold"
                className={refreshing ? "animate-spin" : undefined}
              />
              Refresh
            </button>
          }
        />
        {fx.staleBeyond24h ? (
          <div
            role="alert"
            className="flex items-start gap-2 border-b border-amber-900/50 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-300"
          >
            <WarningDiamond size={15} weight="duotone" className="mt-px shrink-0" />
            Rate stale &gt;24h — purchases should be frozen upstream.
          </div>
        ) : null}
        <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="text-[11px] text-slate-500">Effective rate</div>
            <div className="font-mono text-2xl font-semibold tabular-nums text-emerald-400">
              {effective}
              <span className="text-sm text-slate-500"> / $1</span>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Base rate</div>
            <div className="font-mono text-lg font-semibold tabular-nums text-slate-200">
              {formatMicroNgn(fx.baseRateMicroNgN)}
              <span className="text-xs text-slate-500"> / $1</span>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Spread</div>
            <div className="font-mono text-lg font-semibold tabular-nums text-slate-200">
              {formatCount(fx.spreadBps)} bps
              <span className="text-xs text-slate-500"> ({fx.spreadPct}%)</span>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Source</div>
            <div className="text-sm text-slate-200">{fx.source}</div>
            <div className="text-[11px] text-slate-500" title={formatTimestamp(fx.fetchedAt)}>
              {fx.fetchedAt ? `fetched ${formatAge(fx.fetchedAt)}` : "never fetched"}
            </div>
          </div>
        </div>
      </Panel>

      {/* (b) Edit form */}
      <Panel>
        <PanelHeader title="Adjust FX" />
        <form onSubmit={onSubmit} noValidate className="grid gap-4 p-4 sm:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="fx-spread" className="block text-[11px] text-slate-400">
              Spread (bps, 0–10000)
            </label>
            <input
              id="fx-spread"
              type="text"
              inputMode="numeric"
              value={spreadBps}
              onChange={(e) => setSpreadBps(e.target.value)}
              onBlur={() => blurField("spread")}
              aria-invalid={touched.spread && !!errors.spread}
              aria-describedby={
                touched.spread && errors.spread ? "fx-spread-error" : undefined
              }
              className={fieldClass}
            />
            {touched.spread && errors.spread ? (
              <p id="fx-spread-error" className="text-[11px] text-red-400">
                {errors.spread}
              </p>
            ) : null}
          </div>
          <div className="space-y-1">
            <label htmlFor="fx-base" className="block text-[11px] text-slate-400">
              Base rate (₦ per $1)
            </label>
            <input
              id="fx-base"
              type="text"
              inputMode="decimal"
              value={baseRate}
              onChange={(e) => setBaseRate(e.target.value)}
              onBlur={() => blurField("baseRate")}
              aria-invalid={touched.baseRate && !!errors.baseRate}
              aria-describedby={
                touched.baseRate && errors.baseRate ? "fx-base-error" : undefined
              }
              className={cn(fieldClass, "font-mono tabular-nums")}
            />
            {touched.baseRate && errors.baseRate ? (
              <p id="fx-base-error" className="text-[11px] text-red-400">
                {errors.baseRate}
              </p>
            ) : null}
          </div>
          <div className="space-y-1">
            <label htmlFor="fx-override" className="block text-[11px] text-slate-400">
              Manual override (₦ per $1, empty = off)
            </label>
            <input
              id="fx-override"
              type="text"
              inputMode="decimal"
              placeholder="e.g. 1500"
              value={override}
              onChange={(e) => setOverride(e.target.value)}
              onBlur={() => blurField("override")}
              aria-invalid={touched.override && !!errors.override}
              aria-describedby={
                touched.override && errors.override ? "fx-override-error" : undefined
              }
              className={cn(fieldClass, "font-mono tabular-nums")}
            />
            {touched.override && errors.override ? (
              <p id="fx-override-error" className="text-[11px] text-red-400">
                {errors.override}
              </p>
            ) : null}
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-full bg-sky-600 px-5 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
            >
              {submitting ? "Saving…" : "Save FX settings"}
            </button>
            <p className="mt-2 text-[11px] text-slate-500">
              Rates are stored as micro-NGN (₦ × 10⁶); inputs are converted
              BigInt-safe on submit.
            </p>
          </div>
        </form>
        <p role="status" aria-live="polite" className="sr-only">
          {announce}
        </p>
      </Panel>

      {/* (c) Retail preview calculator */}
      <Panel>
        <PanelHeader title="Retail preview" />
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-left text-[11px] text-slate-400">
                <th scope="col" className="px-3 py-2 font-medium">Unit price</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Landed cost</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Retail</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Gross margin</th>
                <th scope="col" className="px-3 py-2 font-medium">Cost guard</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {previewCalculator.map((row) => (
                <tr key={row.usd} className="hover:bg-slate-900/60">
                  <td className="px-3 py-2 font-mono tabular-nums text-slate-200">
                    ${row.usd.toFixed(2)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-400">
                    {formatKobo(row.landedCostKobo)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-200">
                    {formatKobo(row.retailKobo)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-200">
                    {row.grossMarginPct}%
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={cn(
                        "inline-flex h-5 items-center rounded px-2 text-[11px] font-medium ring-1 ring-inset",
                        row.costGuardOk
                          ? "bg-emerald-500/10 text-emerald-400 ring-emerald-500/30"
                          : "bg-red-500/10 text-red-400 ring-red-500/30",
                      )}
                    >
                      {row.costGuardOk
                        ? `${row.grossMarginPct}% guard OK`
                        : "GUARD FAIL"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* (d) Pricing tiers (read-only) */}
      <Panel>
        <PanelHeader
          title="Pricing tiers"
          action={
            <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
              Tier editing API not exposed yet
            </span>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-left text-[11px] text-slate-400">
                <th scope="col" className="px-3 py-2 font-medium">Category</th>
                <th scope="col" className="px-3 py-2 font-medium">Tier</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Flat fee</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Markup</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Rounding step</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Fixed override</th>
                <th scope="col" className="px-3 py-2 font-medium">Active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {pricingTiers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-slate-500">
                    No pricing tiers configured.
                  </td>
                </tr>
              ) : (
                pricingTiers.map((tier) => (
                  <tr key={tier.id} className="hover:bg-slate-900/60">
                    <td className="px-3 py-2 font-mono text-slate-300">{tier.category}</td>
                    <td className="px-3 py-2 text-slate-300">{tier.tier}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-200">
                      {formatKobo(tier.flatFeeKobo)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-200">
                      {(tier.markupBps / 100).toFixed(2)}%
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-400">
                      {formatKobo(tier.roundingStepKobo)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-400">
                      {tier.fixedOverrideKobo === null
                        ? "—"
                        : formatKobo(tier.fixedOverrideKobo)}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={tier.isActive ? "ok" : "neutral"} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      {error ? (
        <p className="text-xs text-red-400" role="alert">
          Last refresh failed: {error} — showing previous values.
        </p>
      ) : null}
    </div>
  );
}
