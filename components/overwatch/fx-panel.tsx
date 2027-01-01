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
  getPricing,
  patchPricing,
  isOverwatchAuthError,
  formatKobo,
  formatMicroNgn,
  microNgnToNgnParts,
  ngnToMicroNgn,
  formatAge,
  formatTimestamp,
  formatCount,
  type FxData,
  type PricingRule,
  type PricingPatchBody,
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
 * override), retail preview calculator, and editable pricing tiers
 * (PricingTiersPanel loads /api/overwatch/pricing independently).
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
    // Mount-time fetch; setState happens after await, never synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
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

  const { fx, previewCalculator } = data;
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

      {/* (d) Pricing tiers (editable) */}
      <PricingTiersPanel />

      {error ? (
        <p className="text-xs text-red-400" role="alert">
          Last refresh failed: {error} — showing previous values.
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pricing tiers (editable) — loads /api/overwatch/pricing independently.
// Identity fields (category / tier / serviceKey / countryCode) are read-only;
// PATCH only sends the fields that changed for the row's id.
// ---------------------------------------------------------------------------

/** Non-negative integer string (kobo amounts, bigint mode). */
const PRICING_NON_NEG_INT = /^(0|[1-9][0-9]*)$/;
/** Positive integer string (rounding step must divide — ≥ 1). */
const PRICING_POS_INT = /^[1-9][0-9]*$/;

interface PricingRowDraft {
  flatFeeKobo: string;
  markupBps: string;
  roundingStepKobo: string;
  /** "" = no override (PATCH sends null). */
  fixedOverrideKobo: string;
  isActive: boolean;
}

type PricingRowErrors = Partial<Record<keyof PricingRowDraft, string>>;

function draftFromRule(rule: PricingRule): PricingRowDraft {
  return {
    flatFeeKobo: rule.flatFeeKobo,
    markupBps: String(rule.markupBps),
    roundingStepKobo: rule.roundingStepKobo,
    fixedOverrideKobo: rule.fixedOverrideKobo ?? "",
    isActive: rule.isActive,
  };
}

/** Human-readable identity for live-region announcements. */
function ruleLabel(rule: PricingRule): string {
  const scope =
    rule.serviceKey ??
    (rule.countryCode !== null ? `cc ${rule.countryCode}` : "all services");
  return `${rule.category} / ${rule.tier} (${scope})`;
}

/** Client validation mirroring the PATCH route's rules. */
function validatePricingRow(draft: PricingRowDraft): PricingRowErrors {
  const errors: PricingRowErrors = {};
  if (!PRICING_NON_NEG_INT.test(draft.flatFeeKobo.trim())) {
    errors.flatFeeKobo = "Non-negative whole kobo amount";
  }
  const markup = draft.markupBps.trim();
  if (!/^\d+$/.test(markup)) {
    errors.markupBps = "Whole number, 0–10000 bps";
  } else {
    const n = Number.parseInt(markup, 10);
    if (n < 0 || n > 10000) errors.markupBps = "Whole number, 0–10000 bps";
  }
  if (!PRICING_POS_INT.test(draft.roundingStepKobo.trim())) {
    errors.roundingStepKobo = "Positive whole kobo amount";
  }
  const override = draft.fixedOverrideKobo.trim();
  if (override !== "" && !PRICING_NON_NEG_INT.test(override)) {
    errors.fixedOverrideKobo = "Non-negative whole kobo, or empty for none";
  }
  return errors;
}

/** Build the PATCH body from the draft→saved diff; null when nothing changed. */
function buildPricingPatch(
  rule: PricingRule,
  draft: PricingRowDraft,
): PricingPatchBody | null {
  const body: PricingPatchBody = { id: rule.id };
  let changed = false;
  const fee = draft.flatFeeKobo.trim();
  if (fee !== rule.flatFeeKobo) {
    body.flatFeeKobo = fee;
    changed = true;
  }
  const markup = draft.markupBps.trim();
  if (markup !== String(rule.markupBps)) {
    body.markupBps = Number.parseInt(markup, 10);
    changed = true;
  }
  const step = draft.roundingStepKobo.trim();
  if (step !== rule.roundingStepKobo) {
    body.roundingStepKobo = step;
    changed = true;
  }
  const override = draft.fixedOverrideKobo.trim();
  if (override !== (rule.fixedOverrideKobo ?? "")) {
    body.fixedOverrideKobo = override === "" ? null : override;
    changed = true;
  }
  if (draft.isActive !== rule.isActive) {
    body.isActive = draft.isActive;
    changed = true;
  }
  return changed ? body : null;
}

/** BigInt-safe "250" bps → "2.50%" (display only; never float math). */
function bpsToPct(bps: string): string {
  if (!/^\d+$/.test(bps)) return "—";
  try {
    const b = BigInt(bps);
    const whole = (b / 100n).toString();
    const frac = (b % 100n).toString().padStart(2, "0");
    return `${whole}.${frac}%`;
  } catch {
    return "—";
  }
}

/** One numeric cell: label (sr-only, table header labels the column), hint or
 * error line wired via aria-describedby. */
function PricingField({
  id,
  label,
  value,
  hint,
  error,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  hint: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  return (
    <div className="space-y-0.5">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? errorId : hintId}
        className={cn(fieldClass, "w-32 text-right font-mono tabular-nums")}
      />
      {error ? (
        <p id={errorId} className="text-[10px] leading-tight text-red-400">
          {error}
        </p>
      ) : (
        <p id={hintId} className="text-[10px] leading-tight text-slate-500">
          {hint}
        </p>
      )}
    </div>
  );
}

function PricingTiersPanel() {
  const [rules, setRules] = useState<PricingRule[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  const inFlight = useRef(false);

  const [drafts, setDrafts] = useState<Record<string, PricingRowDraft>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, PricingRowErrors>>({});
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(new Set());
  const [announce, setAnnounce] = useState("");

  const load = useCallback(async (manual: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (manual) setRefreshing(true);
    try {
      const pricing = await getPricing();
      setRules(pricing.rules);
      setDrafts(
        Object.fromEntries(pricing.rules.map((r) => [r.id, draftFromRule(r)])),
      );
      setRowErrors({});
      setError(null);
      setAuthExpired(false);
    } catch (e) {
      if (isOverwatchAuthError(e)) setAuthExpired(true);
      setError(e instanceof Error ? e.message : "Failed to load pricing rules");
    } finally {
      inFlight.current = false;
      setRefreshing(false);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Mount-time fetch; setState happens after await, never synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(false);
  }, [load]);

  function updateDraft(rule: PricingRule, patch: Partial<PricingRowDraft>) {
    const current = drafts[rule.id] ?? draftFromRule(rule);
    const next = { ...current, ...patch };
    setDrafts((prev) => ({ ...prev, [rule.id]: next }));
    // Live-revalidate a row only once it already shows errors.
    setRowErrors((prev) => {
      const existing = prev[rule.id];
      if (!existing || Object.keys(existing).length === 0) return prev;
      return { ...prev, [rule.id]: validatePricingRow(next) };
    });
  }

  async function saveRule(rule: PricingRule) {
    if (savingIds.has(rule.id)) return;
    const draft = drafts[rule.id] ?? draftFromRule(rule);
    const nextErrors = validatePricingRow(draft);
    setRowErrors((prev) => ({ ...prev, [rule.id]: nextErrors }));
    if (Object.keys(nextErrors).length > 0) {
      setAnnounce(
        `Pricing rule ${ruleLabel(rule)} has validation errors — nothing saved.`,
      );
      return;
    }
    const body = buildPricingPatch(rule, draft);
    if (!body) return;
    setSavingIds((prev) => new Set(prev).add(rule.id));
    try {
      const result = await patchPricing(body);
      const updated = result.rule;
      setRules((prev) =>
        prev ? prev.map((r) => (r.id === updated.id ? updated : r)) : prev,
      );
      setDrafts((prev) => ({ ...prev, [updated.id]: draftFromRule(updated) }));
      setRowErrors((prev) => ({ ...prev, [updated.id]: {} }));
      setAnnounce(`Pricing rule ${ruleLabel(updated)} saved.`);
    } catch (err) {
      if (isOverwatchAuthError(err)) setAuthExpired(true);
      setAnnounce(
        `Pricing update failed: ${err instanceof Error ? err.message : "unknown error"}`,
      );
    } finally {
      setSavingIds((prev) => {
        const next = new Set(prev);
        next.delete(rule.id);
        return next;
      });
    }
  }

  if (authExpired) return <AuthExpiredNotice />;

  if (loading) {
    return (
      <div aria-busy="true">
        <Skeleton className="h-48 bg-slate-800" />
      </div>
    );
  }

  if (error && !rules) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-red-400">
          Could not load pricing rules: {error}
        </p>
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

  if (!rules) return null;

  return (
    <Panel>
      <PanelHeader
        title="Pricing tiers"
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
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-left text-[11px] text-slate-400">
              <th scope="col" className="px-3 py-2 font-medium">Category</th>
              <th scope="col" className="px-3 py-2 font-medium">Tier</th>
              <th scope="col" className="px-3 py-2 font-medium">Service / country</th>
              <th scope="col" className="px-3 py-2 font-medium">Flat fee (₦)</th>
              <th scope="col" className="px-3 py-2 font-medium">Markup (bps)</th>
              <th scope="col" className="px-3 py-2 font-medium">Rounding step (₦)</th>
              <th scope="col" className="px-3 py-2 font-medium">Fixed override (₦)</th>
              <th scope="col" className="px-3 py-2 font-medium">Active</th>
              <th scope="col" className="px-3 py-2">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {rules.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-slate-500">
                  No pricing rules configured.
                </td>
              </tr>
            ) : (
              rules.map((rule) => {
                const draft = drafts[rule.id] ?? draftFromRule(rule);
                const errors = rowErrors[rule.id] ?? {};
                const isSaving = savingIds.has(rule.id);
                const hasChanges = buildPricingPatch(rule, draft) !== null;
                return (
                  <tr key={rule.id} className="align-top hover:bg-slate-900/60">
                    <td className="px-3 py-2 font-mono text-slate-300">
                      {rule.category}
                    </td>
                    <td className="px-3 py-2 text-slate-300">{rule.tier}</td>
                    <td className="px-3 py-2 text-slate-400">
                      {rule.serviceKey ?? "—"}
                      {rule.countryCode !== null ? (
                        <span className="ml-1 text-slate-500">
                          cc {rule.countryCode}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">
                      <PricingField
                        id={`pricing-${rule.id}-fee`}
                        label={`Flat fee for ${ruleLabel(rule)}`}
                        value={draft.flatFeeKobo}
                        hint={formatKobo(draft.flatFeeKobo)}
                        error={errors.flatFeeKobo}
                        onChange={(v) => updateDraft(rule, { flatFeeKobo: v })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <PricingField
                        id={`pricing-${rule.id}-markup`}
                        label={`Markup in bps for ${ruleLabel(rule)}`}
                        value={draft.markupBps}
                        hint={bpsToPct(draft.markupBps)}
                        error={errors.markupBps}
                        onChange={(v) => updateDraft(rule, { markupBps: v })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <PricingField
                        id={`pricing-${rule.id}-step`}
                        label={`Rounding step for ${ruleLabel(rule)}`}
                        value={draft.roundingStepKobo}
                        hint={formatKobo(draft.roundingStepKobo)}
                        error={errors.roundingStepKobo}
                        onChange={(v) =>
                          updateDraft(rule, { roundingStepKobo: v })
                        }
                      />
                    </td>
                    <td className="px-3 py-2">
                      <PricingField
                        id={`pricing-${rule.id}-override`}
                        label={`Fixed override for ${ruleLabel(rule)} (empty = none)`}
                        value={draft.fixedOverrideKobo}
                        hint={
                          draft.fixedOverrideKobo.trim() === ""
                            ? "none"
                            : formatKobo(draft.fixedOverrideKobo)
                        }
                        error={errors.fixedOverrideKobo}
                        onChange={(v) =>
                          updateDraft(rule, { fixedOverrideKobo: v })
                        }
                      />
                    </td>
                    <td className="px-3 py-2">
                      <label className="flex w-fit cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                        <input
                          type="checkbox"
                          checked={draft.isActive}
                          onChange={(e) =>
                            updateDraft(rule, { isActive: e.target.checked })
                          }
                          className="size-3.5 accent-sky-600"
                        />
                        <span className="sr-only">
                          Active for {ruleLabel(rule)}
                        </span>
                        <span aria-hidden="true">
                          {draft.isActive ? "Active" : "Inactive"}
                        </span>
                      </label>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center justify-end gap-2">
                        {hasChanges && !isSaving ? (
                          <StatusBadge status="unsaved" />
                        ) : null}
                        <button
                          type="button"
                          onClick={() => void saveRule(rule)}
                          disabled={isSaving || !hasChanges}
                          className="rounded-full border border-slate-700 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                        >
                          {isSaving ? "Saving…" : "Save"}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {error ? (
        <p className="border-t border-slate-800 px-4 py-2 text-xs text-red-400" role="alert">
          Last refresh failed: {error} — showing previous values.
        </p>
      ) : null}
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>
    </Panel>
  );
}
