"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowClockwise,
  ArrowRight,
  CaretDown,
  CheckCircle,
  CircleNotch,
  Wallet,
  WarningCircle,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, fetchWallet } from "@/lib/api-client";
import { authClient } from "@/lib/auth-client";
import type {
  CatalogTier,
  SmmCatalogItem,
  SmmPricingSnapshot,
} from "@/lib/catalog-types";
import { formatKobo } from "@/lib/format";
import {
  createSmmOrder,
  type CreateSmmOrderResult,
} from "@/lib/orders-client";
import { computeSmmPriceKobo } from "@/lib/pricing-preview";
import {
  platformPatternForMetric,
  validateSmmLink,
} from "@/lib/smm-validation";
import { cn } from "@/lib/utils";

type SmmOrderFormProps = {
  items: SmmCatalogItem[];
  pricing: Record<CatalogTier, SmmPricingSnapshot> | null;
  initialServiceId?: string;
};

type FormError = {
  message: string;
  tone: "danger" | "warning";
  action?: { href: string; label: string };
};

type ParsedQuantity =
  | { ok: true; value: bigint }
  | { ok: false; message: string };

type PricePreview =
  | { status: "empty" }
  | { status: "invalid" }
  | { status: "out_of_range"; min: number; max: number }
  | { status: "no_pricing" }
  | { status: "guard" }
  | { status: "ok"; chargedKobo: bigint; quantity: bigint };

const COUNT_FORMAT = new Intl.NumberFormat("en-NG");

function formatCount(value: number | bigint): string {
  return COUNT_FORMAT.format(value);
}

function parseBigIntOrNull(raw: string): bigint | null {
  const cleaned = raw.replace(/[,\s]/g, "");
  if (!/^\d+$/.test(cleaned)) return null;
  try {
    return BigInt(cleaned);
  } catch {
    return null;
  }
}

function parseQuantityInput(
  raw: string,
  min: number,
  max: number,
): ParsedQuantity {
  const cleaned = raw.replace(/[,\s]/g, "");
  if (!cleaned) return { ok: false, message: "Enter a quantity." };
  if (!/^\d+$/.test(cleaned)) {
    return {
      ok: false,
      message: "Use whole numbers only — no decimals, letters, or symbols.",
    };
  }
  let value: bigint;
  try {
    value = BigInt(cleaned);
  } catch {
    return { ok: false, message: "Enter a valid whole number of units." };
  }
  if (value < BigInt(min)) {
    return {
      ok: false,
      message: `Enter at least ${formatCount(min)} units.`,
    };
  }
  if (value > BigInt(max)) {
    return {
      ok: false,
      message: `Enter no more than ${formatCount(max)} units.`,
    };
  }
  return { ok: true, value };
}

const INPUT_CLASS = cn(
  "h-11 rounded-lg border-slate-200 bg-white text-sm text-[#0F172A] placeholder:text-slate-400",
  "focus-visible:border-[#2563EB] focus-visible:ring-[#2563EB]/20",
  "user-invalid:border-rose-500 user-invalid:ring-1 user-invalid:ring-rose-500/20",
);

const SELECT_CLASS = cn(
  "h-11 w-full appearance-none rounded-lg border border-slate-200 bg-white px-3 pr-9 text-sm text-[#0F172A] transition-colors",
  "focus-visible:border-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/20",
  "disabled:cursor-not-allowed disabled:opacity-60",
);

/**
 * SMM order form — service selector, target link, quantity, and live BigInt
 * price preview. Mirrors the backend validation and pricing so the preview
 * matches POST /api/smm-orders exactly. Never displays provider names, raw
 * IDs, or USD/upstream costs.
 */
export function SmmOrderForm({
  items,
  pricing,
  initialServiceId,
}: SmmOrderFormProps) {
  const router = useRouter();

  const [selectedId, setSelectedId] = useState(() => {
    if (initialServiceId && items.some((item) => item.id === initialServiceId)) {
      return initialServiceId;
    }
    return items[0]?.id ?? "";
  });
  const [link, setLink] = useState("");
  const [linkTouched, setLinkTouched] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("");
  const [quantityTouched, setQuantityTouched] = useState(false);
  const [quantityError, setQuantityError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<FormError | null>(null);
  const [result, setResult] = useState<CreateSmmOrderResult | null>(null);
  const [walletKobo, setWalletKobo] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState("");

  const linkRef = useRef<HTMLInputElement>(null);
  const quantityRef = useRef<HTMLInputElement>(null);
  const successHeadingRef = useRef<HTMLHeadingElement>(null);

  // Optional wallet balance (hidden on signed-out or any failure).
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const session = await authClient.getSession();
        if (!active || !session?.data?.user) return;
        const wallet = await fetchWallet();
        if (!active || wallet.mocked) return;
        setWalletKobo(wallet.data.availableKobo);
      } catch {
        // Balance display is a nice-to-have — never block ordering on it.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Move focus to the confirmation heading when the success panel replaces
  // the form so keyboard/screen-reader users don't lose their place.
  useEffect(() => {
    if (result) successHeadingRef.current?.focus();
  }, [result]);

  const selectedItem =
    items.find((item) => item.id === selectedId) ?? items[0];

  if (!selectedItem) return null;

  const pattern = platformPatternForMetric(selectedItem.metric);
  const platformLabel = pattern?.platform ?? "the platform";
  const pricingSnapshot = pricing ? (pricing[selectedItem.tier] ?? null) : null;

  const linkHint = pattern
    ? `Paste a full https:// link for ${pattern.platform} — e.g. ${pattern.example}`
    : "Paste a full https:// link to the profile, post, or channel.";

  const cleanedQuantity = quantity.replace(/[,\s]/g, "");
  const quantityBig = parseBigIntOrNull(quantity);

  let preview: PricePreview;
  if (!pricingSnapshot) {
    preview = { status: "no_pricing" };
  } else if (!cleanedQuantity) {
    preview = { status: "empty" };
  } else if (quantityBig === null) {
    preview = { status: "invalid" };
  } else if (
    quantityBig < BigInt(selectedItem.minQuantity) ||
    quantityBig > BigInt(selectedItem.maxQuantity)
  ) {
    preview = {
      status: "out_of_range",
      min: selectedItem.minQuantity,
      max: selectedItem.maxQuantity,
    };
  } else {
    try {
      const computed = computeSmmPriceKobo(
        BigInt(selectedItem.rateMicroUsd),
        quantityBig,
        pricingSnapshot,
      );
      if (computed.ok) {
        preview = {
          status: "ok",
          chargedKobo: computed.chargedKobo,
          quantity: quantityBig,
        };
      } else if (computed.reason === "price_guard_exceeded") {
        preview = { status: "guard" };
      } else {
        preview = { status: "invalid" };
      }
    } catch {
      preview = { status: "invalid" };
    }
  }

  const guardExceeded = preview.status === "guard";
  const submitDisabled = submitting || guardExceeded;

  const presetCandidates = [
    selectedItem.minQuantity,
    100,
    500,
    1000,
    5000,
    10000,
  ];
  const presets = Array.from(new Set(presetCandidates))
    .filter(
      (value) =>
        value >= selectedItem.minQuantity && value <= selectedItem.maxQuantity,
    )
    .sort((a, b) => a - b)
    .slice(0, 5);

  function handleServiceChange(event: ChangeEvent<HTMLSelectElement>) {
    const nextItem = items.find((item) => item.id === event.target.value);
    if (!nextItem) return;
    setSelectedId(nextItem.id);
    setFormError(null);
    // Re-check any values the user already entered against the new platform
    // and quantity bounds; untouched fields stay quiet until blur/submit.
    if (linkTouched) {
      const check = validateSmmLink(link, nextItem.metric);
      setLinkError(check.ok ? null : check.reason);
    } else {
      setLinkError(null);
    }
    if (quantityTouched) {
      const parsed = parseQuantityInput(
        quantity,
        nextItem.minQuantity,
        nextItem.maxQuantity,
      );
      setQuantityError(parsed.ok ? null : parsed.message);
    } else {
      setQuantityError(null);
    }
  }

  function handleLinkChange(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.value;
    setLink(next);
    if (formError) setFormError(null);
    if (linkTouched) {
      const check = validateSmmLink(next, selectedItem.metric);
      setLinkError(check.ok ? null : check.reason);
    }
  }

  function handleLinkBlur() {
    setLinkTouched(true);
    const check = validateSmmLink(link, selectedItem.metric);
    if (check.ok) {
      setLinkError(null);
    } else {
      setLinkError(check.reason);
      setLiveMessage(check.reason);
    }
  }

  function handleQuantityChange(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.value;
    setQuantity(next);
    if (formError) setFormError(null);
    if (quantityTouched) {
      const parsed = parseQuantityInput(
        next,
        selectedItem.minQuantity,
        selectedItem.maxQuantity,
      );
      setQuantityError(parsed.ok ? null : parsed.message);
    }
  }

  function handleQuantityBlur() {
    setQuantityTouched(true);
    const parsed = parseQuantityInput(
      quantity,
      selectedItem.minQuantity,
      selectedItem.maxQuantity,
    );
    if (parsed.ok) {
      setQuantityError(null);
    } else {
      setQuantityError(parsed.message);
      setLiveMessage(parsed.message);
    }
  }

  function applyPreset(value: number) {
    if (submitting) return;
    const next = String(value);
    setQuantity(next);
    setQuantityTouched(true);
    const parsed = parseQuantityInput(
      next,
      selectedItem.minQuantity,
      selectedItem.maxQuantity,
    );
    setQuantityError(parsed.ok ? null : parsed.message);
    setFormError(null);
    setLiveMessage(`Quantity set to ${formatCount(value)}.`);
    requestAnimationFrame(() => quantityRef.current?.focus());
  }

  function applySubmitError(err: unknown) {
    if (!(err instanceof ApiError)) {
      setFormError({
        tone: "danger",
        message: "We couldn't reach AllOTP. Check your connection and try again.",
      });
      return;
    }

    const serverText =
      err.message && !err.message.startsWith("Request failed with status")
        ? err.message
        : null;

    switch (err.status) {
      case 400: {
        const lower = (serverText ?? "").toLowerCase();
        if (
          lower.includes("link") ||
          lower.includes("url") ||
          lower.includes("https")
        ) {
          setLinkTouched(true);
          setLinkError(
            serverText ?? "Enter a valid https:// link for this service.",
          );
          requestAnimationFrame(() => linkRef.current?.focus());
        } else if (lower.includes("quantity")) {
          setQuantityTouched(true);
          setQuantityError(
            serverText ?? "Quantity out of range for this service.",
          );
          requestAnimationFrame(() => quantityRef.current?.focus());
        } else {
          setFormError({
            tone: "danger",
            message:
              serverText ??
              "Check your link and quantity and try again.",
          });
        }
        return;
      }
      case 402:
        setFormError({
          tone: "warning",
          message: "Insufficient wallet balance",
          action: { href: "/deposit", label: "Top up your wallet" },
        });
        return;
      case 403:
        setFormError({
          tone: "warning",
          message:
            serverText ??
            "Verify your email address before placing an order.",
          action: {
            href: "/account",
            label: "Go to your account to verify your email",
          },
        });
        return;
      case 404:
        setFormError({
          tone: "danger",
          message:
            "This service is no longer available. Choose another service or browse the catalog.",
          action: { href: "/smm", label: "Browse SMM services" },
        });
        return;
      case 409:
        setFormError({
          tone: "warning",
          message:
            "You already have an active order for this link and metric. Wait for it to finish before ordering again.",
        });
        return;
      case 422:
        if ((serverText ?? "").includes("price_guard_exceeded")) {
          setFormError({
            tone: "warning",
            message:
              "Pricing changed for this quantity — adjust quantity or try again later.",
          });
        } else {
          setFormError({
            tone: "warning",
            message:
              serverText ??
              "This order can't be placed right now. Adjust your selection and try again.",
          });
        }
        return;
      case 429:
        setFormError({
          tone: "warning",
          message: "Too many requests — please wait a moment.",
        });
        return;
      case 503:
        setFormError({
          tone: "warning",
          message: "Pricing is temporarily unavailable. Please try again shortly.",
        });
        return;
      default:
        setFormError({
          tone: "danger",
          message:
            err.status >= 500
              ? "Something went wrong placing your order. Please try again."
              : "We couldn't place your order. Please try again.",
        });
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const linkCheck = validateSmmLink(link, selectedItem.metric);
    const parsedQty = parseQuantityInput(
      quantity,
      selectedItem.minQuantity,
      selectedItem.maxQuantity,
    );

    setLinkTouched(true);
    setQuantityTouched(true);
    setLinkError(linkCheck.ok ? null : linkCheck.reason);
    setQuantityError(parsedQty.ok ? null : parsedQty.message);

    if (!linkCheck.ok) {
      requestAnimationFrame(() => linkRef.current?.focus());
      return;
    }
    if (!parsedQty.ok) {
      requestAnimationFrame(() => quantityRef.current?.focus());
      return;
    }
    if (!pricingSnapshot) {
      setFormError({
        tone: "warning",
        message: "Ordering isn't available right now. Please try again later.",
      });
      return;
    }

    const price = computeSmmPriceKobo(
      BigInt(selectedItem.rateMicroUsd),
      parsedQty.value,
      pricingSnapshot,
    );
    if (!price.ok) {
      if (price.reason === "price_guard_exceeded") {
        setFormError({
          tone: "warning",
          message:
            "This quantity isn't available right now. Try a smaller quantity.",
        });
        requestAnimationFrame(() => quantityRef.current?.focus());
      } else {
        setFormError({
          tone: "danger",
          message:
            "We couldn't calculate a price for this quantity. Check the quantity and try again.",
        });
        requestAnimationFrame(() => quantityRef.current?.focus());
      }
      return;
    }

    const quantityNumber = Number(parsedQty.value);
    if (!Number.isSafeInteger(quantityNumber) || quantityNumber <= 0) {
      setQuantityError("Enter a valid whole number of units.");
      requestAnimationFrame(() => quantityRef.current?.focus());
      return;
    }

    setSubmitting(true);
    setLiveMessage("Placing your order…");

    try {
      const created = await createSmmOrder({
        smmServiceId: selectedItem.id,
        link: link.trim(),
        quantity: quantityNumber,
      });
      setSubmitting(false);
      setResult(created);
      setLiveMessage(
        `Order placed. ${formatKobo(created.chargedKobo)} charged to your wallet.`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setLiveMessage("Your session has expired. Redirecting to sign in…");
        const callbackPath = `/smm/order?service=${encodeURIComponent(selectedItem.id)}`;
        router.push(`/sign-in?callbackURL=${encodeURIComponent(callbackPath)}`);
        // Keep submitting=true so the button stays disabled while navigating.
        return;
      }
      setSubmitting(false);
      applySubmitError(err);
    }
  }

  function resetForm() {
    setResult(null);
    setLink("");
    setLinkTouched(false);
    setLinkError(null);
    setQuantity("");
    setQuantityTouched(false);
    setQuantityError(null);
    setFormError(null);
    setSubmitting(false);
    setLiveMessage("Ready for another order.");
    requestAnimationFrame(() => linkRef.current?.focus());
  }

  function renderPreview() {
    if (preview.status === "ok") {
      return (
        <>
          <p className="mt-1 font-mono text-2xl font-semibold leading-tight tabular-nums text-foreground">
            {formatKobo(preview.chargedKobo)}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            For {formatCount(preview.quantity)} units · Includes all fees ·
            held from your wallet when you order
          </p>
        </>
      );
    }
    if (preview.status === "guard") {
      return (
        <p className="mt-2 flex items-start gap-1.5 text-sm font-medium text-amber-700">
          <WarningCircle
            size={16}
            weight="fill"
            className="mt-0.5 shrink-0 text-amber-500"
            aria-hidden="true"
          />
          <span>This quantity isn&apos;t available right now</span>
        </p>
      );
    }
    if (preview.status === "no_pricing") {
      return (
        <p className="mt-2 text-sm text-muted-foreground">
          Price preview unavailable
        </p>
      );
    }
    if (preview.status === "empty" || preview.status === "invalid") {
      return (
        <p className="mt-2 text-sm text-muted-foreground">
          Enter a quantity to see the price.
        </p>
      );
    }
    return (
      <p className="mt-2 text-sm text-muted-foreground">
        Enter a quantity between {formatCount(preview.min)} and{" "}
        {formatCount(preview.max)} to see the price.
      </p>
    );
  }

  return (
    <>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {liveMessage}
      </div>

      {result ? (
        <section
          className="rounded-xl border border-border bg-card p-6 md:p-8"
          aria-labelledby="smm-success-heading"
        >
          <div className="flex flex-col items-center text-center">
            <span
              className="flex size-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"
              aria-hidden="true"
            >
              <CheckCircle size={28} weight="duotone" />
            </span>
            <h2
              id="smm-success-heading"
              ref={successHeadingRef}
              tabIndex={-1}
              className="mt-4 text-xl font-semibold tracking-tight outline-none"
            >
              Order placed — Still Dropping
            </h2>
            <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
              We&apos;ve received your order and started processing it.
            </p>

            <div className="mt-5 w-full max-w-sm space-y-3 rounded-lg border border-border bg-muted/40 p-4 text-left">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-xs text-muted-foreground">
                  Amount charged
                </span>
                <span className="font-mono text-base font-semibold tabular-nums text-foreground">
                  {formatKobo(result.chargedKobo)}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3">
                <span className="shrink-0 text-xs text-muted-foreground">
                  Order reference
                </span>
                <span className="break-all text-right font-mono text-xs tabular-nums text-foreground">
                  {result.orderId}
                </span>
              </div>
            </div>

            <p className="mt-4 max-w-sm text-xs leading-relaxed text-muted-foreground">
              Orders usually start within minutes. Track progress under Orders.
            </p>

            <div className="mt-5 flex w-full max-w-sm flex-col-reverse gap-2 sm:flex-row sm:justify-center">
              <Link
                href="/orders"
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] px-5 text-sm font-medium text-white transition-colors hover:bg-[#1d4ed8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
              >
                View my orders
                <ArrowRight size={14} weight="bold" aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-5 text-sm font-medium text-[#0F172A] transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
              >
                <ArrowClockwise size={14} weight="bold" aria-hidden="true" />
                Place another order
              </button>
            </div>
            <Link
              href="/smm"
              className="mt-4 text-xs font-medium text-[#2563EB] underline underline-offset-2 hover:text-[#1d4ed8]"
            >
              Browse all SMM services
            </Link>
          </div>
        </section>
      ) : (
        <form
          onSubmit={onSubmit}
          noValidate
          aria-labelledby="smm-order-heading"
          className="space-y-6 rounded-xl border border-border bg-card p-5 md:p-6"
        >
          <p className="text-xs text-muted-foreground">
            All fields are required.
          </p>

          <div className="space-y-2">
            <Label
              htmlFor="smm-service"
              className="text-sm font-medium text-[#0F172A]"
            >
              Service <span aria-hidden="true" className="text-rose-600">*</span>
            </Label>
            <div className="relative">
              <select
                id="smm-service"
                name="service"
                required
                value={selectedItem.id}
                onChange={handleServiceChange}
                disabled={submitting}
                aria-describedby="smm-service-hint"
                className={SELECT_CLASS}
              >
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.serviceName}
                  </option>
                ))}
              </select>
              <CaretDown
                size={14}
                weight="bold"
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
            </div>
            <div
              id="smm-service-hint"
              className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"
            >
              <span>{platformLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Min {formatCount(selectedItem.minQuantity)} · Max{" "}
                {formatCount(selectedItem.maxQuantity)} units
              </span>
              {selectedItem.refill && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Refill enabled</span>
                </>
              )}
              {selectedItem.cancel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Cancellation available</span>
                </>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label
              htmlFor="smm-link"
              className="text-sm font-medium text-[#0F172A]"
            >
              Target link <span aria-hidden="true" className="text-rose-600">*</span>
            </Label>
            <p id="smm-link-hint" className="text-xs leading-relaxed text-muted-foreground">
              {linkHint}
            </p>
            <Input
              ref={linkRef}
              id="smm-link"
              name="link"
              type="url"
              inputMode="url"
              enterKeyHint="next"
              autoComplete="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              value={link}
              onChange={handleLinkChange}
              onBlur={handleLinkBlur}
              disabled={submitting}
              placeholder={pattern?.example ?? "https://"}
              aria-invalid={linkError ? "true" : "false"}
              aria-describedby={
                linkError ? "smm-link-hint smm-link-error" : "smm-link-hint"
              }
              className={cn(
                INPUT_CLASS,
                linkError && "border-rose-500 ring-1 ring-rose-500/20",
              )}
            />
            {linkError && (
              <p
                id="smm-link-error"
                data-error="true"
                className="flex items-start gap-1.5 text-xs leading-relaxed text-rose-600"
              >
                <WarningCircle
                  size={13}
                  weight="fill"
                  className="mt-0.5 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  <span className="sr-only">Error: </span>
                  {linkError}
                </span>
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label
              htmlFor="smm-quantity"
              className="text-sm font-medium text-[#0F172A]"
            >
              Quantity <span aria-hidden="true" className="text-rose-600">*</span>
            </Label>
            <p id="smm-quantity-hint" className="text-xs text-muted-foreground">
              Min {formatCount(selectedItem.minQuantity)} · Max{" "}
              {formatCount(selectedItem.maxQuantity)} units. Whole numbers only.
            </p>
            <Input
              ref={quantityRef}
              id="smm-quantity"
              name="quantity"
              type="text"
              inputMode="numeric"
              enterKeyHint="done"
              autoComplete="off"
              maxLength={12}
              required
              value={quantity}
              onChange={handleQuantityChange}
              onBlur={handleQuantityBlur}
              disabled={submitting}
              placeholder={String(selectedItem.minQuantity)}
              aria-invalid={quantityError ? "true" : "false"}
              aria-describedby={
                quantityError
                  ? "smm-quantity-hint smm-quantity-error"
                  : "smm-quantity-hint"
              }
              className={cn(
                INPUT_CLASS,
                "font-mono tabular-nums",
                quantityError && "border-rose-500 ring-1 ring-rose-500/20",
              )}
            />
            {quantityError && (
              <p
                id="smm-quantity-error"
                data-error="true"
                className="flex items-start gap-1.5 text-xs leading-relaxed text-rose-600"
              >
                <WarningCircle
                  size={13}
                  weight="fill"
                  className="mt-0.5 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  <span className="sr-only">Error: </span>
                  {quantityError}
                </span>
              </p>
            )}
            {presets.length > 0 && (
              <div
                className="flex flex-wrap gap-2 pt-1"
                role="group"
                aria-label="Quick quantities"
              >
                {presets.map((value) => {
                  const selected =
                    quantityBig !== null && quantityBig === BigInt(value);
                  const isMin = value === selectedItem.minQuantity;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => applyPreset(value)}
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
                      {isMin ? `Min (${formatCount(value)})` : formatCount(value)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div
            id="smm-price-preview"
            aria-labelledby="smm-price-heading"
            aria-live="off"
            className="rounded-xl border border-border bg-muted/40 p-4"
          >
            <h2 id="smm-price-heading" className="text-xs font-medium text-foreground">
              Order total
            </h2>
            {renderPreview()}
          </div>

          {walletKobo !== null && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Wallet
                  size={14}
                  weight="duotone"
                  className="text-[#2563EB]"
                  aria-hidden="true"
                />
                Wallet balance
              </span>
              <span className="font-mono font-medium tabular-nums text-foreground">
                {formatKobo(walletKobo)}
              </span>
            </div>
          )}

          {formError && (
            <div
              role="alert"
              className={cn(
                "flex items-start gap-2.5 rounded-lg border p-3.5 text-xs",
                formError.tone === "warning"
                  ? "border-amber-200 bg-amber-50"
                  : "border-rose-200 bg-rose-50",
              )}
            >
              <WarningCircle
                size={16}
                weight="fill"
                className={cn(
                  "mt-0.5 shrink-0",
                  formError.tone === "warning"
                    ? "text-amber-500"
                    : "text-rose-500",
                )}
                aria-hidden="true"
              />
              <div className="space-y-1.5">
                <p className="leading-relaxed text-[#0F172A]">
                  {formError.message}
                </p>
                {formError.action && (
                  <Link
                    href={formError.action.href}
                    className="inline-block font-medium text-[#1D4ED8] underline underline-offset-2 hover:text-[#1e40af]"
                  >
                    {formError.action.label}
                  </Link>
                )}
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <Button
              type="submit"
              disabled={submitDisabled}
              aria-busy={submitting}
              className="h-11 w-full rounded-lg bg-[#2563EB] font-medium text-white shadow-none hover:bg-[#1d4ed8] disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <CircleNotch
                    size={16}
                    className="mr-2 animate-spin"
                    aria-hidden="true"
                  />
                  Placing order…
                </>
              ) : preview.status === "ok" ? (
                `Place order — ${formatKobo(preview.chargedKobo)}`
              ) : (
                "Place order"
              )}
            </Button>
            <p className="text-center text-xs leading-relaxed text-muted-foreground">
              The amount is held from your wallet when you order. Partial
              delivery is refunded automatically.
            </p>
          </div>
        </form>
      )}
    </>
  );
}
