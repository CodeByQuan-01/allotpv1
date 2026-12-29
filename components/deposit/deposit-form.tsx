"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CircleNotch,
  ShieldCheck,
  WarningCircle,
} from "@phosphor-icons/react";
import { ApiError, createDeposit, serverErrorMessage } from "@/lib/api-client";
import {
  MIN_DEPOSIT_NAIRA,
  depositFeeKobo,
  formatKobo,
  parseNairaToKobo,
} from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** Quick-amount presets (naira + display label). */
const PRESETS = [
  { naira: 1000, label: "₦1,000" },
  { naira: 2000, label: "₦2,000" },
  { naira: 5000, label: "₦5,000" },
  { naira: 10000, label: "₦10,000" },
] as const;

const AMOUNT_INPUT_CLASS = cn(
  "h-11 rounded-lg border-slate-200 bg-white pl-7 font-mono text-base tabular-nums text-[#0F172A] placeholder:text-slate-400",
  "focus-visible:border-[#2563EB] focus-visible:ring-[#2563EB]/20",
  // Native constraint errors (Baseline :user-invalid) — no raw :invalid.
  "user-invalid:border-rose-500 user-invalid:ring-1 user-invalid:ring-rose-500/20",
);

/**
 * Deposit form — the key live screen.
 *
 * Amount is typed as whole naira (text input, digits only), converted to
 * integer kobo with BigInt, and posted to /api/deposits/create; on success
 * the browser is sent to the Bachs hosted checkout URL. The fee breakdown
 * updates live as the amount is typed (1.5%, capped at ₦2,000).
 *
 * Accessibility: errors appear on blur/submit only (never while typing),
 * clear on input, are announced through one polite live region, and the
 * submit button is only disabled once a valid submission has started.
 */
export function DepositForm() {
  const router = useRouter();
  const amountRef = useRef<HTMLInputElement>(null);

  const [amount, setAmount] = useState("");
  const [amountError, setAmountError] = useState<string | null>(null);
  /** Mirrors el.matches(":user-invalid") so aria-invalid stays truthful. */
  const [nativeInvalid, setNativeInvalid] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  /** Single polite announcement region for the page. */
  const [liveMessage, setLiveMessage] = useState("");

  const amountKobo = parseNairaToKobo(amount);
  const feeKobo = amountKobo !== null ? depositFeeKobo(amountKobo) : null;
  const totalKobo =
    amountKobo !== null && feeKobo !== null ? amountKobo + feeKobo : null;
  const showAmountError = amountError !== null || nativeInvalid;

  function validateAmount(raw: string): string | null {
    const cleaned = raw.trim();
    if (!cleaned) return "Enter an amount.";
    if (!/^\d+$/.test(cleaned)) return "Use digits only — no symbols.";
    const naira = BigInt(cleaned);
    if (naira < MIN_DEPOSIT_NAIRA) {
      return `Enter at least ${formatKobo(MIN_DEPOSIT_NAIRA * 100n)}.`;
    }
    return null;
  }

  function handleAmountChange(event: ChangeEvent<HTMLInputElement>) {
    // Digits only: strip ₦, commas, spaces and letters as they're typed.
    const next = event.target.value.replace(/\D/g, "");
    setAmount(next);
    // Errors clear on input — never nag while the user is fixing things.
    if (amountError) {
      setAmountError(null);
      setNativeInvalid(false);
    }
    if (formError || unverified) {
      setFormError(null);
      setUnverified(false);
    }
  }

  function handleAmountBlur() {
    const el = amountRef.current;
    setNativeInvalid(el ? el.matches(":user-invalid") : false);
    const err = validateAmount(amount);
    setAmountError(err);
    if (err) setLiveMessage(err);
  }

  function applyPreset(naira: number, label: string) {
    if (submitting) return;
    setAmount(String(naira));
    setAmountError(null);
    setNativeInvalid(false);
    setFormError(null);
    setUnverified(false);
    amountRef.current?.focus();
    setLiveMessage(`Amount set to ${label}.`);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);
    setUnverified(false);

    const err = validateAmount(amount);
    if (err) {
      // Failed submit: show the error and move focus to the invalid field.
      setAmountError(err);
      setLiveMessage(err);
      amountRef.current?.focus();
      return;
    }

    const kobo = parseNairaToKobo(amount);
    if (kobo === null) {
      setAmountError("Enter a valid amount.");
      setLiveMessage("Enter a valid amount.");
      amountRef.current?.focus();
      return;
    }

    // Valid submission started — disable to prevent double-posting.
    setSubmitting(true);
    setLiveMessage("Creating your secure checkout…");

    try {
      const result = await createDeposit(kobo);
      setLiveMessage("Redirecting to secure checkout…");
      window.location.href = result.checkoutUrl;
      // Keep the button disabled/spinning while the browser navigates.
    } catch (err) {
      setSubmitting(false);

      if (err instanceof ApiError) {
        if (err.status === 401) {
          setLiveMessage("Your session expired. Redirecting to sign in…");
          router.replace("/sign-in?callbackURL=/deposit");
          return;
        }
        if (err.status === 403) {
          setUnverified(true);
          setFormError(
            serverErrorMessage(err, "Email not verified. Check your inbox."),
          );
          return;
        }
        if (err.status === 400) {
          const body = err.body as { minimumKobo?: unknown } | null;
          const minimumKobo = body?.minimumKobo;
          if (typeof minimumKobo === "string") {
            // Below-minimum rejection → inline field error.
            const msg = serverErrorMessage(
              err,
              `Enter at least ${formatKobo(minimumKobo)}.`,
            );
            setAmountError(msg);
            setLiveMessage(msg);
            amountRef.current?.focus();
            return;
          }
          setFormError(
            serverErrorMessage(
              err,
              "We couldn't start your deposit. Please check the amount and try again.",
            ),
          );
          return;
        }
      }

      setFormError(
        "Something went wrong starting your deposit. Please try again.",
      );
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      {/* One polite live region announces validation + submission progress. */}
      <div role="status" aria-live="polite" className="sr-only">
        {liveMessage}
      </div>

      <div className="space-y-2">
        <Label htmlFor="deposit-amount" className="text-sm font-medium text-[#0F172A]">
          Amount
        </Label>
        <p id="deposit-amount-hint" className="text-xs text-muted-foreground">
          Minimum ₦1,000. Whole naira only.
        </p>
        <div className="relative">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center font-mono text-base text-slate-400"
          >
            ₦
          </span>
          <Input
            ref={amountRef}
            id="deposit-amount"
            name="amount"
            type="text"
            inputMode="numeric"
            enterKeyHint="done"
            autoComplete="off"
            required
            pattern="\d+"
            value={amount}
            onChange={handleAmountChange}
            onBlur={handleAmountBlur}
            disabled={submitting}
            placeholder="2000"
            aria-invalid={showAmountError ? "true" : "false"}
            aria-describedby={
              showAmountError
                ? "deposit-amount-hint deposit-amount-error"
                : "deposit-amount-hint"
            }
            className={cn(
              AMOUNT_INPUT_CLASS,
              amountError && "border-rose-500 ring-1 ring-rose-500/20",
            )}
          />
        </div>
        {showAmountError && (
          <p
            id="deposit-amount-error"
            data-error="true"
            className="text-xs text-rose-600"
          >
            {amountError ?? "Enter an amount of at least ₦1,000."}
          </p>
        )}

        <div
          className="flex flex-wrap gap-2 pt-1"
          role="group"
          aria-label="Quick amounts"
        >
          {PRESETS.map(({ naira, label }) => {
            const selected = amount === String(naira);
            return (
              <button
                key={naira}
                type="button"
                onClick={() => applyPreset(naira, label)}
                disabled={submitting}
                aria-pressed={selected}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 font-mono text-xs font-medium tabular-nums transition-colors",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]",
                  "disabled:opacity-60",
                  selected
                    ? "border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8]"
                    : "border-slate-200 bg-white text-[#0F172A] hover:border-[#2563EB]/40 hover:bg-slate-50",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border border-border bg-muted/40 p-4">
        <h2 className="text-xs font-medium text-foreground">Fee breakdown</h2>
        {totalKobo !== null && amountKobo !== null && feeKobo !== null ? (
          <p className="mt-2 flex flex-wrap items-baseline gap-x-1.5 font-mono text-sm tabular-nums">
            <span className="font-semibold">{formatKobo(amountKobo)}</span>
            <span className="text-muted-foreground">+</span>
            <span className="text-muted-foreground">
              {formatKobo(feeKobo)} fee
            </span>
            <span className="text-muted-foreground">≈</span>
            <span className="font-semibold text-[#1D4ED8]">
              {formatKobo(totalKobo)} total
            </span>
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            Enter an amount to see your total.
          </p>
        )}
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          Processing fee (1.5%, capped at ₦2,000) is calculated at checkout by
          our payment provider.
          {amountKobo !== null && (
            <> Your wallet is credited the full {formatKobo(amountKobo)}.</>
          )}
        </p>
      </div>

      {unverified && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs"
        >
          <WarningCircle
            size={16}
            weight="fill"
            className="mt-0.5 shrink-0 text-amber-500"
            aria-hidden="true"
          />
          <div className="space-y-1.5">
            <p className="leading-relaxed text-[#0F172A]">
              {formError ?? "Email not verified."} Verify your email to unlock
              deposits.
            </p>
            <Link
              href="/account"
              className="font-medium text-[#1D4ED8] underline underline-offset-2 hover:text-[#1e40af]"
            >
              Go to your account to resend the verification email
            </Link>
          </div>
        </div>
      )}

      {formError && !unverified && (
        <p role="status" className="text-xs text-rose-600">
          {formError}
        </p>
      )}

      <div className="space-y-2.5">
        <Button
          type="submit"
          disabled={submitting}
          className="h-11 w-full rounded-lg bg-[#2563EB] font-medium text-white shadow-none hover:bg-[#1d4ed8] disabled:opacity-60"
        >
          {submitting ? (
            <>
              <CircleNotch size={16} className="mr-2 animate-spin" aria-hidden="true" />
              Redirecting to secure checkout…
            </>
          ) : totalKobo !== null ? (
            `Pay ${formatKobo(totalKobo)} total`
          ) : (
            "Continue to checkout"
          )}
        </Button>
        <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck
            size={14}
            weight="regular"
            className="text-emerald-600"
            aria-hidden="true"
          />
          Bank transfer or OPay — no cards.
        </p>
      </div>
    </form>
  );
}