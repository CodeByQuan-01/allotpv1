import { cn } from "@/lib/utils";

/**
 * Colour tone for order / provider statuses across the console:
 * emerald = OK, amber = warning, red = danger, sky = info, slate = neutral.
 */
export function statusTone(status: string): "ok" | "warn" | "danger" | "info" | "neutral" {
  switch (status.toLowerCase()) {
    case "received":
    case "captured":
    case "succeeded":
    case "completed":
    case "delivered":
    case "live":
    case "ok":
      return "ok";
    case "pending":
    case "in_progress":
    case "processing":
    case "partial":
    case "mock":
    case "live_test":
      return "warn";
    case "failed":
    case "cancelled":
    case "canceled":
    case "expired":
    case "refunded":
    case "released":
      return "danger";
    case "insufficient_balance":
    case "cooldown":
      return "info";
    default:
      return "neutral";
  }
}

const toneClasses: Record<ReturnType<typeof statusTone>, string> = {
  ok: "bg-emerald-500/10 text-emerald-400 ring-emerald-500/30",
  warn: "bg-amber-500/10 text-amber-400 ring-amber-500/30",
  danger: "bg-red-500/10 text-red-400 ring-red-500/30",
  info: "bg-sky-500/10 text-sky-400 ring-sky-500/30",
  neutral: "bg-slate-500/10 text-slate-400 ring-slate-500/30",
};

export function StatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 w-fit shrink-0 items-center rounded px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ring-1 ring-inset",
        toneClasses[statusTone(status)],
        className,
      )}
    >
      {status}
    </span>
  );
}
