"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle,
  CircleNotch,
  Clock,
  WarningCircle,
} from "@phosphor-icons/react";
import { ApiError, fetchDeposit } from "@/lib/api-client";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MockedChip, MockedNote } from "@/components/dashboard/mocked-note";

const POLL_INTERVAL_MS = 5000;
/** ~2 minutes of polling before we settle into the honest "still waiting" note. */
const MAX_POLLS = 24;

type FailedStatus = "failed" | "expired" | "underpaid";

type Phase =
  | { kind: "polling"; mocked: boolean; exhausted: boolean }
  | { kind: "succeeded"; mocked: boolean }
  | { kind: "failed"; status: FailedStatus; mocked: boolean }
  | { kind: "error"; message: string };

function isFailedStatus(status: string): status is FailedStatus {
  return status === "failed" || status === "expired" || status === "underpaid";
}

const FAILED_COPY: Record<
  FailedStatus,
  { title: string; body: string }
> = {
  failed: {
    title: "Payment failed",
    body: "The payment did not complete, so your wallet was not credited for this deposit. If your bank shows a debit, it is usually reversed automatically — keep this reference and contact support if it doesn't clear.",
  },
  expired: {
    title: "Checkout expired",
    body: "This checkout session expired before payment was confirmed, so your wallet was not credited. No action is needed — you can start a new deposit anytime.",
  },
  underpaid: {
    title: "Payment underpaid",
    body: "The amount received was less than the deposit amount, so the deposit could not be credited in full. Our team will reconcile it — keep this reference and contact support if you need help.",
  },
};

/**
 * "Awaiting payment confirmation" panel for /deposit/success.
 *
 * The redirect from Bachs checkout is NOT proof of payment — the wallet is
 * credited by the verified webhook. This panel polls GET /api/deposits/:id
 * every ~5s (up to ~2min); while the status endpoint is still pending (404 →
 * mock) it shows an honest "we're waiting, no action needed" note instead of
 * pretending a payment cleared.
 */
export function DepositSuccessPanel({ depositId }: { depositId: string | null }) {
  const [phase, setPhase] = useState<Phase>({
    kind: "polling",
    mocked: false,
    exhausted: false,
  });
  const [attempt, setAttempt] = useState(0);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (!depositId) return;
    let active = true;
    let timer: number | undefined;
    let polls = 0;

    async function poll() {
      polls += 1;
      setAttempt(polls);
      try {
        const { data, mocked } = await fetchDeposit(depositId!);
        if (!active) return;
        if (data.status === "succeeded") {
          setPhase({ kind: "succeeded", mocked });
          return;
        }
        if (isFailedStatus(data.status)) {
          setPhase({ kind: "failed", status: data.status, mocked });
          return;
        }
        if (polls >= MAX_POLLS) {
          setPhase({ kind: "polling", mocked, exhausted: true });
          return;
        }
        setPhase({ kind: "polling", mocked, exhausted: false });
        timer = window.setTimeout(poll, POLL_INTERVAL_MS);
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          setPhase({
            kind: "error",
            message:
              "Please sign in to check your deposit status. Your wallet still updates automatically.",
          });
          return;
        }
        setPhase({
          kind: "error",
          message:
            "We couldn't reach the server to check your deposit. Your wallet still updates automatically — no action needed.",
        });
      }
    }

    void poll();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [depositId, retryKey]);

  const primaryButtonClass = cn(
    buttonVariants(),
    "h-10 rounded-lg bg-[#2563EB] px-5 font-medium text-white hover:bg-[#1d4ed8]",
  );

  if (!depositId) {
    return (
      <div className="space-y-5 text-center">
        <WarningCircle
          size={32}
          weight="duotone"
          className="mx-auto text-amber-500"
          aria-hidden="true"
        />
        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold tracking-tight">
            No deposit reference found
          </h1>
          <p className="text-sm text-muted-foreground">
            This page needs a deposit reference from your checkout. If you
            completed a payment, check your deposit history — your wallet
            updates automatically.
          </p>
        </div>
        <div className="flex flex-col items-center justify-center gap-2.5 sm:flex-row">
          <Link href="/deposit/history" className={primaryButtonClass}>
            View deposit history
          </Link>
          <Link
            href="/dashboard"
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-10 rounded-lg px-5 font-medium",
            )}
          >
            Back to dashboard
          </Link>
        </div>
      </div>
    );
  }

  if (phase.kind === "succeeded") {
    return (
      <div className="space-y-5 text-center">
        <CheckCircle
          size={36}
          weight="duotone"
          className="mx-auto text-emerald-600"
          aria-hidden="true"
        />
        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold tracking-tight">
            Payment confirmed
          </h1>
          <p className="text-sm text-muted-foreground">
            Your wallet has been credited. Thanks for depositing with AllOTP.
          </p>
          {phase.mocked && (
            <MockedNote className="justify-center pt-1">
              Status came from placeholder data until the deposits API goes
              live.
            </MockedNote>
          )}
        </div>
        <Link href="/wallet" className={primaryButtonClass}>
          View my wallet
        </Link>
      </div>
    );
  }

  if (phase.kind === "failed") {
    const copy = FAILED_COPY[phase.status];
    return (
      <div className="space-y-5 text-center">
        <WarningCircle
          size={32}
          weight="duotone"
          className="mx-auto text-amber-500"
          aria-hidden="true"
        />
        <div className="space-y-1.5">
          <h1 className="flex items-center justify-center gap-2 text-xl font-semibold tracking-tight">
            {copy.title}
            {phase.mocked && <MockedChip label="Demo data" />}
          </h1>
          <p className="mx-auto max-w-md text-sm leading-relaxed text-muted-foreground">
            {copy.body}
          </p>
          <p className="font-mono text-xs tabular-nums text-muted-foreground/80">
            Reference: <span className="break-all">{depositId}</span>
          </p>
        </div>
        <div className="flex flex-col items-center justify-center gap-2.5 sm:flex-row">
          <Link href="/deposit" className={primaryButtonClass}>
            Start a new deposit
          </Link>
          <Link
            href="/deposit/history"
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-10 rounded-lg px-5 font-medium",
            )}
          >
            View deposit history
          </Link>
        </div>
      </div>
    );
  }

  if (phase.kind === "error") {
    return (
      <div className="space-y-5 text-center">
        <WarningCircle
          size={32}
          weight="duotone"
          className="mx-auto text-amber-500"
          aria-hidden="true"
        />
        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold tracking-tight">
            Awaiting payment confirmation
          </h1>
          <p role="alert" className="text-sm text-muted-foreground">
            {phase.message}
          </p>
        </div>
        <div className="flex flex-col items-center justify-center gap-2.5 sm:flex-row">
          <Button
            variant="outline"
            className="h-10 rounded-lg px-5 font-medium"
            onClick={() => {
              setPhase({ kind: "polling", mocked: false, exhausted: false });
              setRetryKey((k) => k + 1);
            }}
          >
            Try again
          </Button>
          <Link href="/deposit/history" className={primaryButtonClass}>
            View deposit history
          </Link>
        </div>
      </div>
    );
  }

  // kind === "polling"
  return (
    <div className="space-y-5 text-center">
      <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-[#EFF6FF]">
        {phase.exhausted ? (
          <Clock size={24} weight="duotone" className="text-[#2563EB]" aria-hidden="true" />
        ) : (
          <CircleNotch
            size={24}
            className="animate-spin text-[#2563EB]"
            aria-hidden="true"
          />
        )}
      </div>
      <div className="space-y-1.5">
        <h1 className="flex items-center justify-center gap-2 text-xl font-semibold tracking-tight">
          Awaiting payment confirmation
          {phase.mocked && <MockedChip label="Demo data" />}
        </h1>
        <p role="status" className="mx-auto max-w-md text-sm leading-relaxed text-muted-foreground">
          We&apos;re waiting for your payment to confirm. Your wallet updates
          automatically — no action needed.
          {phase.mocked &&
            " The deposit status API is being wired, so this page can't confirm yet — it will update automatically once it's live."}
        </p>
        <p className="font-mono text-xs tabular-nums text-muted-foreground/80">
          Reference: <span className="break-all">{depositId}</span>
          {!phase.exhausted && attempt > 0 && (
            <span className="sr-only">
              {" "}
              Checking for confirmation, attempt {attempt}.
            </span>
          )}
        </p>
      </div>
      <div className="flex flex-col items-center justify-center gap-2.5 sm:flex-row">
        <Link href="/deposit/history" className={primaryButtonClass}>
          View deposit history
        </Link>
        <Link
          href="/dashboard"
          className={cn(
            buttonVariants({ variant: "outline" }),
            "h-10 rounded-lg px-5 font-medium",
          )}
        >
          Back to dashboard
        </Link>
      </div>
    </div>
  );
}