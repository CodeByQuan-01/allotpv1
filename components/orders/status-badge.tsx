"use client";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { StatusMeta, StatusTone } from "./order-status";

const TONE_CLASS: Record<StatusTone, string> = {
  info: "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]",
  success: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warning: "border-amber-200 bg-amber-50 text-amber-700",
  neutral: "border-border bg-card text-muted-foreground",
  muted: "border-slate-200 bg-slate-100 text-slate-600",
};

/**
 * Pill badge for an order status. The text label always carries the meaning
 * (never color alone); the small dot is decorative and only shown for
 * in-progress tones.
 */
export function StatusBadge({ meta }: { meta: StatusMeta }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "h-auto gap-1.5 rounded-full border px-2.5 py-1 text-[11px] leading-none font-medium whitespace-nowrap",
        TONE_CLASS[meta.tone],
      )}
    >
      {meta.tone === "info" ? (
        <span
          aria-hidden="true"
          className="size-1.5 rounded-full bg-current motion-safe:animate-pulse"
        />
      ) : null}
      {meta.label}
    </Badge>
  );
}
