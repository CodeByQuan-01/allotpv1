"use client";

import type { ReactNode } from "react";
import { Info } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

/**
 * Surfaces that a value came from the mock fallback because the backing API
 * isn't deployed yet (route answered 404). Kept subtle on purpose — the
 * page still works, the data just isn't live.
 */

/** Small amber pill: "Demo data". */
export function MockedChip({
  label = "Demo data",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700",
        className,
      )}
    >
      {label}
    </span>
  );
}

/** One-line explanatory note with an info icon. */
export function MockedNote({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground",
        className,
      )}
    >
      <Info size={14} weight="regular" className="mt-px shrink-0 text-amber-500" />
      <span>{children}</span>
    </p>
  );
}