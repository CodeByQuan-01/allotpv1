import type { Metadata } from "next";
import { RefundsTable } from "@/components/overwatch/refunds-table";

export const metadata: Metadata = {
  title: "Refunds — Overwatch (AllOTP internal)",
  robots: { index: false, follow: false },
};

// Auth-gated segment: the client-side OverwatchGuard swaps {children} for a
// skeleton/"Restricted" screen during prerender, so this page is intentionally
// not in the render tree until the session check passes. Opts out of
// instant-navigation validation: nextjs.org/docs/messages/instant-unrendered-segment
export const instant = false;

export default function OverwatchRefundsPage() {
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-slate-100">
          Refunds & failed orders
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Every refunded, released, expired, cancelled, or failed order — with
          CSV export for reconciliation.
        </p>
      </header>
      <RefundsTable />
    </div>
  );
}
