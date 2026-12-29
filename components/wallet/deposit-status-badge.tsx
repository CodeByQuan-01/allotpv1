"use client";

import type { DepositStatus } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const STATUS_CLASSES: Record<DepositStatus, string> = {
  pending: "bg-amber-100 text-amber-700",
  succeeded: "bg-emerald-100 text-emerald-700",
  failed: "bg-rose-100 text-rose-700",
  expired: "bg-slate-100 text-slate-600",
  underpaid: "bg-amber-100 text-amber-700",
};

const FALLBACK_CLASS = "bg-slate-100 text-slate-600";

/** Pill badge for a deposit's status (matches the account page's inline badges). */
export function DepositStatusBadge({ status }: { status: DepositStatus }) {
  const classes =
    (STATUS_CLASSES as Record<string, string>)[status] ?? FALLBACK_CLASS;
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize",
        classes,
      )}
    >
      {status}
    </span>
  );
}