"use client";

import Link from "next/link";
import { ArrowClockwise, WarningCircle } from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const PRIMARY_LINK_CLASS = cn(
  buttonVariants(),
  "h-10 rounded-lg bg-[#2563EB] px-5 text-sm font-medium text-white shadow-none hover:bg-[#1d4ed8]",
);

/** Skeleton rows for an order tab while the first load runs. */
export function OrdersLoadingState({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <ul aria-hidden="true" className="space-y-3">
        {[0, 1, 2].map((row) => (
          <li key={row} className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-4">
              <Skeleton className="h-4 w-24 rounded animate-none motion-safe:animate-pulse" />
              <Skeleton className="h-5 w-28 rounded-full animate-none motion-safe:animate-pulse" />
            </div>
            <Skeleton className="mt-3 h-4 w-3/4 rounded animate-none motion-safe:animate-pulse" />
            <Skeleton className="mt-3 h-3 w-44 rounded animate-none motion-safe:animate-pulse" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Inline error with a Retry button for a failed order-tab load. */
export function OrdersErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-border bg-card p-6 text-center"
    >
      <WarningCircle
        size={28}
        weight="duotone"
        className="mx-auto text-amber-500"
        aria-hidden="true"
      />
      <p className="mt-2 text-sm font-medium text-foreground">{message}</p>
      <Button
        type="button"
        variant="outline"
        onClick={onRetry}
        className="mt-4 h-9 gap-1.5 rounded-lg border-slate-200 bg-white px-4 text-xs font-medium text-[#0F172A] shadow-none hover:bg-slate-50"
      >
        <ArrowClockwise size={14} aria-hidden="true" />
        Retry
      </Button>
    </div>
  );
}

/** Friendly empty state with a duotone icon and a primary CTA. */
export function OrdersEmptyState({
  icon: EmptyIcon,
  title,
  description,
  ctaHref,
  ctaLabel,
}: {
  icon: Icon;
  title: string;
  description: string;
  ctaHref: string;
  ctaLabel: string;
}) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card/60 px-6 py-10 text-center">
      <span
        className="mx-auto flex size-12 items-center justify-center rounded-full bg-[#EFF6FF]"
        aria-hidden="true"
      >
        <EmptyIcon size={24} weight="duotone" className="text-[#2563EB]" />
      </span>
      <h2 className="mt-3 text-sm font-semibold text-foreground">{title}</h2>
      <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
        {description}
      </p>
      <Link href={ctaHref} className={cn(PRIMARY_LINK_CLASS, "mt-4")}>
        {ctaLabel}
      </Link>
    </div>
  );
}

/**
 * Subtle auto-update note shown while the active tab has orders in progress,
 * plus a small stale indicator if the latest background refresh failed.
 */
export function FeedNotice({
  inProgress,
  stale,
}: {
  inProgress: boolean;
  stale: boolean;
}) {
  if (!inProgress) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="size-1.5 rounded-full bg-[#2563EB] motion-safe:animate-pulse"
        />
        Updates automatically while orders are in progress.
      </span>
      {stale ? (
        <span
          role="status"
          className="inline-flex items-center gap-1 font-medium text-amber-700"
        >
          <WarningCircle size={13} weight="fill" aria-hidden="true" />
          Couldn&apos;t refresh just now — retrying…
        </span>
      ) : null}
    </div>
  );
}
