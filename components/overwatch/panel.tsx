import type * as React from "react";
import { cn } from "@/lib/utils";

/** Dark-slate console panel (card) — the shared surface for Overwatch. */
function Panel({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "rounded-lg border border-slate-800 bg-slate-900/60",
        className,
      )}
      {...props}
    />
  );
}

/** Panel with a header row (title + optional action area). */
function PanelHeader({
  title,
  action,
  className,
}: {
  title: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3",
        className,
      )}
    >
      <h2 className="text-sm font-semibold text-slate-100">{title}</h2>
      {action ? <div className="flex items-center gap-2">{action}</div> : null}
    </div>
  );
}

export { Panel, PanelHeader };
