import type { Metadata } from "next";
import { FxPanel } from "@/components/overwatch/fx-panel";

export const metadata: Metadata = {
  title: "FX & Repricing — Overwatch (AllOTP internal)",
  robots: { index: false, follow: false },
};

// Auth-gated segment: the client-side OverwatchGuard swaps {children} for a
// skeleton/"Restricted" screen during prerender, so this page is intentionally
// not in the render tree until the session check passes. Opts out of
// instant-navigation validation: nextjs.org/docs/messages/instant-unrendered-segment
export const instant = false;

export default function OverwatchFxPage() {
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-slate-100">
          FX & repricing
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Naira/USD rate, spread, manual override, and the retail price preview
          produced by the current pricing tiers.
        </p>
      </header>
      <FxPanel />
    </div>
  );
}
