"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type SyntheticEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  CheckCircle,
  CircleNotch,
  Copy,
  LockKey,
  ShieldCheck,
  Wallet,
  WarningCircle,
} from "@phosphor-icons/react";
import { authClient } from "@/lib/auth-client";
import { ApiError, fetchWallet } from "@/lib/api-client";
import {
  createOtpOrder,
  type CreateOtpOrderResult,
} from "@/lib/orders-client";
import { formatKobo } from "@/lib/format";
import { cn } from "@/lib/utils";

type BuyNumberPanelProps = {
  /** Catalog service key (e.g. "whatsapp"). */
  serviceKey: string;
  /** Customer-facing app name. */
  serviceName: string;
  /** Customer-facing country/region label. */
  countryLabel: string;
  /** Resolved customer price in integer kobo (string), or null if unavailable. */
  priceKobo: string | null;
};

type PurchaseError = {
  message: string;
  actionHref?: string;
  actionLabel?: string;
};

type SessionState = "checking" | "signed-in" | "signed-out";

const PRIMARY_BUTTON_CLASS =
  "inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 text-sm font-medium text-white transition-colors hover:bg-[#1d4ed8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] disabled:pointer-events-none disabled:opacity-60 motion-reduce:transition-none";

const SECONDARY_BUTTON_CLASS =
  "inline-flex h-10 items-center justify-center rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] disabled:pointer-events-none disabled:opacity-60 motion-reduce:transition-none";

const DIALOG_CONFIRM_CLASS =
  "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-medium text-white transition-colors hover:bg-[#1d4ed8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] disabled:pointer-events-none disabled:opacity-60 motion-reduce:transition-none";

const INLINE_LINK_CLASS =
  "rounded-md font-medium text-[#2563EB] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]";

/** Map a failed POST /api/orders to customer-friendly copy + next step. */
function describePurchaseError(err: unknown): PurchaseError {
  if (err instanceof ApiError) {
    if (err.status === 403) {
      return {
        message: "Verify your email to place orders",
        actionHref: "/account",
        actionLabel: "Verify your email",
      };
    }
    if (err.status === 402) {
      return {
        message: "Insufficient wallet balance",
        actionHref: "/deposit",
        actionLabel: "Add money to your wallet",
      };
    }
    if (err.status === 404) {
      return { message: "This service is no longer available" };
    }
    if (err.status === 422) {
      return {
        message: "Pricing for this service changed — please try again later",
      };
    }
    if (err.status === 429) {
      return {
        message: "Too many requests — please wait a moment and try again",
      };
    }
    if (err.status === 503) {
      return {
        message: "No numbers available right now — please try again shortly",
      };
    }
    if (err.status >= 500) {
      // Never surface raw 5xx internals to customers.
      return {
        message: "Something went wrong placing your order. Please try again.",
      };
    }
    return {
      message: err.message || "We couldn't place your order. Please try again.",
    };
  }
  return {
    message:
      "We couldn't place your order. Check your connection and try again.",
  };
}

/** Integer kobo comparison — never float math. */
function isBalanceBelowPrice(balanceKobo: string, priceKobo: string): boolean {
  try {
    return BigInt(balanceKobo) < BigInt(priceKobo);
  } catch {
    return false;
  }
}

function shortOrderRef(orderId: string): string {
  return orderId.length > 8 ? orderId.slice(0, 8) : orderId;
}

/**
 * Purchase panel for an OTP service: shows the resolved price, checks the
 * session/wallet on mount, confirms the wallet hold in an accessible native
 * <dialog>, then POSTs to /api/orders via `createOtpOrder`.
 *
 * Accessibility: native modal dialog handles focus containment, Escape and
 * focus return; Cancel is focused on open and disabled while submitting;
 * errors use role="alert"; success is announced via role="status".
 */
export function BuyNumberPanel({
  serviceKey,
  serviceName,
  countryLabel,
  priceKobo,
}: BuyNumberPanelProps) {
  const router = useRouter();
  const titleId = useId();
  const descriptionId = useId();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const buyButtonRef = useRef<HTMLButtonElement>(null);
  const successRef = useRef<HTMLDivElement>(null);
  const restartFocusRef = useRef(false);

  const [sessionState, setSessionState] = useState<SessionState>("checking");
  const [balanceKobo, setBalanceKobo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<PurchaseError | null>(null);
  const [order, setOrder] = useState<CreateOtpOrderResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [liveMessage, setLiveMessage] = useState("");

  const servicePath = `/services/${encodeURIComponent(serviceKey)}`;
  const signInHref = `/sign-in?callbackURL=${encodeURIComponent(servicePath)}`;
  const priceLabel = priceKobo !== null ? formatKobo(priceKobo) : "Unavailable";

  const refreshBalance = useCallback(async () => {
    try {
      const result = await fetchWallet();
      setBalanceKobo(result.mocked ? null : result.data.availableKobo);
    } catch {
      setBalanceKobo(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    authClient
      .getSession()
      .then(async ({ data }) => {
        if (!active) return;
        if (!data?.user) {
          setSessionState("signed-out");
          return;
        }
        setSessionState("signed-in");
        try {
          const result = await fetchWallet();
          if (!active) return;
          setBalanceKobo(result.mocked ? null : result.data.availableKobo);
        } catch {
          // Balance is optional — omit it if the wallet call fails.
        }
      })
      .catch(() => {
        if (active) setSessionState("signed-out");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (order) {
      successRef.current?.focus();
    } else if (restartFocusRef.current) {
      restartFocusRef.current = false;
      buyButtonRef.current?.focus();
    }
  }, [order]);

  function openDialog() {
    if (pending || priceKobo === null) return;
    setError(null);
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    // Start on the safe action (Cancel); the browser returns focus to the
    // Buy button when the dialog closes without a purchase.
    cancelButtonRef.current?.focus();
  }

  function closeDialog() {
    if (pending) return;
    dialogRef.current?.close("cancel");
  }

  function handleDialogCancel(event: SyntheticEvent<HTMLDialogElement>) {
    // Escape / back gesture: stay open while the order request is in flight.
    if (pending) event.preventDefault();
  }

  function handleDialogClose() {
    if (dialogRef.current) dialogRef.current.returnValue = "";
    setError(null);
  }

  async function handleConfirm() {
    if (pending || priceKobo === null) return;
    setPending(true);
    setError(null);
    setLiveMessage("Placing your order…");

    try {
      const result = await createOtpOrder({ serviceKey });
      // The success card is a role="status" region (and receives focus), so
      // clear the progress announcement instead of duplicating it here.
      setLiveMessage("");
      setOrder(result);
      setCopied(false);
      dialogRef.current?.close("success");
      setPending(false);
    } catch (err) {
      setPending(false);

      if (err instanceof ApiError && err.status === 401) {
        setError({
          message: "Your session expired. Redirecting to sign in…",
          actionHref: signInHref,
          actionLabel: "Sign in",
        });
        router.push(signInHref);
        return;
      }

      // Errors render in a role="alert" block inside the dialog; the live
      // region stays reserved for progress + copy feedback.
      setError(describePurchaseError(err));
    }
  }

  function handleBuyAnother() {
    setOrder(null);
    setError(null);
    setCopied(false);
    setLiveMessage("");
    restartFocusRef.current = true;
    void refreshBalance();
  }

  async function handleCopyReference() {
    if (!order) return;
    try {
      await navigator.clipboard.writeText(order.orderId);
      setCopied(true);
      setLiveMessage("Order reference copied.");
    } catch {
      // Clipboard unavailable — the reference is still visible on screen.
    }
  }

  const shortOnBalance =
    sessionState === "signed-in" &&
    balanceKobo !== null &&
    priceKobo !== null &&
    isBalanceBelowPrice(balanceKobo, priceKobo);

  return (
    <>
      {/* Persistent polite live region for progress + copy feedback. */}
      <div role="status" aria-live="polite" className="sr-only">
        {liveMessage}
      </div>

      {order ? (
        <div
          ref={successRef}
          tabIndex={-1}
          role="status"
          className="rounded-2xl border border-emerald-200 bg-card p-5 outline-none md:p-6"
        >
          <span className="flex size-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <CheckCircle size={24} weight="duotone" aria-hidden="true" />
          </span>
          <h2 className="mt-4 text-lg font-semibold tracking-tight text-foreground">
            Order placed — waiting for SMS
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            Your number is being assigned. The code will appear in Orders as
            soon as the SMS arrives.
          </p>

          <dl className="mt-4 space-y-2.5 rounded-xl border border-border bg-muted/40 p-4 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Reference</dt>
              <dd className="flex items-center gap-1.5">
                <span
                  className="font-mono font-medium tabular-nums text-foreground"
                  title={order.orderId}
                >
                  {shortOrderRef(order.orderId)}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyReference()}
                  aria-label={
                    copied ? "Order reference copied" : "Copy order reference"
                  }
                  className="inline-flex size-6 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] motion-reduce:transition-none"
                >
                  {copied ? (
                    <Check
                      size={12}
                      weight="bold"
                      className="text-emerald-600"
                      aria-hidden="true"
                    />
                  ) : (
                    <Copy size={12} aria-hidden="true" />
                  )}
                </button>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Status</dt>
              <dd>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                  <span
                    className="size-1.5 rounded-full bg-amber-500 motion-safe:animate-pulse"
                    aria-hidden="true"
                  />
                  Waiting for SMS
                </span>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Held from wallet</dt>
              <dd className="font-mono font-semibold tabular-nums text-foreground">
                {formatKobo(order.chargedKobo)}
              </dd>
            </div>
          </dl>

          <div className="mt-4 space-y-3">
            <Link href="/orders" className={PRIMARY_BUTTON_CLASS}>
              View my order
            </Link>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleBuyAnother}
                className={cn(INLINE_LINK_CLASS, "text-xs")}
              >
                Buy another
              </button>
              <span aria-hidden="true" className="text-muted-foreground/50">
                ·
              </span>
              <Link
                href="/deposit"
                className="rounded-md text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
              >
                Add money
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card p-5 md:p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                Buy a number
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                One-time payment from your naira wallet.
              </p>
            </div>
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#2563EB]">
              <LockKey size={20} weight="duotone" aria-hidden="true" />
            </span>
          </div>

          <dl className="mt-5 space-y-2 rounded-xl border border-border bg-muted/40 p-4 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">Price per number</dt>
              <dd className="font-mono font-semibold tabular-nums text-foreground">
                {priceLabel}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">If no SMS arrives</dt>
              <dd className="text-right text-xs text-muted-foreground">
                Refunded automatically
              </dd>
            </div>
          </dl>

          {priceKobo === null ? (
            <>
              <button
                type="button"
                disabled
                className={cn(PRIMARY_BUTTON_CLASS, "mt-5")}
              >
                Unavailable
              </button>
              <p className="mt-2.5 text-center text-xs leading-relaxed text-muted-foreground">
                This service is temporarily unavailable. Please check back
                shortly.
              </p>
            </>
          ) : sessionState === "checking" ? (
            <>
              <button
                type="button"
                disabled
                aria-busy="true"
                className={cn(PRIMARY_BUTTON_CLASS, "mt-5")}
              >
                Buy number
              </button>
              <p className="mt-2.5 flex items-center justify-center gap-1.5 text-center text-xs leading-relaxed text-muted-foreground">
                <ShieldCheck
                  size={14}
                  weight="regular"
                  className="shrink-0 text-emerald-600"
                  aria-hidden="true"
                />
                Held from your wallet · auto-refunded if no SMS arrives
              </p>
            </>
          ) : sessionState === "signed-out" ? (
            <>
              <Link
                href={signInHref}
                className={cn(PRIMARY_BUTTON_CLASS, "mt-5")}
              >
                Sign in to buy
              </Link>
              <p className="mt-2.5 text-center text-xs leading-relaxed text-muted-foreground">
                You&apos;ll come straight back to this page after signing in.
              </p>
            </>
          ) : (
            <>
              <button
                ref={buyButtonRef}
                type="button"
                onClick={openDialog}
                aria-haspopup="dialog"
                className={cn(PRIMARY_BUTTON_CLASS, "mt-5")}
              >
                Buy number
              </button>

              {balanceKobo !== null && (
                <p className="mt-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <Wallet size={14} weight="regular" aria-hidden="true" />
                    Wallet balance
                  </span>
                  <span className="font-mono font-medium tabular-nums text-foreground">
                    {formatKobo(balanceKobo)}
                  </span>
                </p>
              )}

              {shortOnBalance && (
                <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-[#0F172A]">
                  <WarningCircle
                    size={15}
                    weight="fill"
                    className="mt-0.5 shrink-0 text-amber-500"
                    aria-hidden="true"
                  />
                  <span>
                    Your balance is below this price.{" "}
                    <Link
                      href="/deposit"
                      className="font-medium text-[#1D4ED8] underline underline-offset-2 hover:text-[#1e40af]"
                    >
                      Add money
                    </Link>{" "}
                    to your wallet.
                  </span>
                </p>
              )}

              <p className="mt-3 flex items-start justify-center gap-1.5 text-center text-xs leading-relaxed text-muted-foreground">
                <ShieldCheck
                  size={14}
                  weight="regular"
                  className="mt-0.5 shrink-0 text-emerald-600"
                  aria-hidden="true"
                />
                Held from your wallet · auto-refunded if no SMS arrives
              </p>
            </>
          )}
        </div>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onCancel={handleDialogCancel}
        onClose={handleDialogClose}
        className="m-auto max-h-[calc(100svh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-slate-950/40 backdrop:overscroll-contain"
      >
        <div className="p-5 md:p-6">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#EFF6FF] text-[#2563EB]">
              <ShieldCheck size={20} weight="duotone" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id={titleId}
                className="text-base font-semibold tracking-tight text-foreground"
              >
                Confirm your order
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {serviceName} · {countryLabel}
              </p>
            </div>
          </div>

          <p
            id={descriptionId}
            className="mt-4 text-sm leading-relaxed text-foreground"
          >
            <span className="font-mono font-semibold tabular-nums">
              {priceLabel}
            </span>{" "}
            will be held from your wallet. If no SMS arrives, it is refunded
            automatically.
          </p>

          {balanceKobo !== null && (
            <p className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
              <span>Wallet balance</span>
              <span className="font-mono font-medium tabular-nums text-foreground">
                {formatKobo(balanceKobo)}
              </span>
            </p>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs"
            >
              <WarningCircle
                size={16}
                weight="fill"
                className="mt-0.5 shrink-0 text-rose-500"
                aria-hidden="true"
              />
              <div className="space-y-1.5">
                <p className="leading-relaxed text-[#0F172A]">
                  {error.message}
                </p>
                {error.actionHref && error.actionLabel && (
                  <Link
                    href={error.actionHref}
                    className="inline-block font-medium text-[#1D4ED8] underline underline-offset-2 hover:text-[#1e40af]"
                  >
                    {error.actionLabel}
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-border bg-muted/30 p-4 sm:flex-row sm:justify-end md:px-6">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={closeDialog}
            disabled={pending}
            className={SECONDARY_BUTTON_CLASS}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={pending || priceKobo === null}
            aria-busy={pending}
            className={DIALOG_CONFIRM_CLASS}
          >
            {pending ? (
              <>
                <CircleNotch
                  size={16}
                  className="animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                Placing order…
              </>
            ) : (
              `Confirm & buy — ${priceLabel}`
            )}
          </button>
        </div>
      </dialog>
    </>
  );
}
