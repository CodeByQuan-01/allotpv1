import type { Metadata } from "next";
import { SolvencyCard } from "@/components/overwatch/solvency-card";

export const metadata: Metadata = {
  title: "Overview — Overwatch (AllOTP internal)",
  robots: { index: false, follow: false },
};

// Auth-gated segment: the client-side OverwatchGuard swaps {children} for a
// skeleton/"Restricted" screen during prerender, so this page is intentionally
// not in the render tree until the session check passes. Opts out of
// instant-navigation validation: nextjs.org/docs/messages/instant-unrendered-segment
export const instant = false;

export default function OverwatchOverviewPage() {
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-slate-100">
          Overview
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Solvency & runway — what customers are owed, what sits upstream, and
          what is actually withdrawable.
        </p>
      </header>
      <SolvencyCard />
    </div>
  );
}
