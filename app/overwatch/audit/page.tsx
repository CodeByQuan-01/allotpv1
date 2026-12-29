import type { Metadata } from "next";
import { AuditTable } from "@/components/overwatch/audit-table";

export const metadata: Metadata = {
  title: "Audit — Overwatch (AllOTP internal)",
  robots: { index: false, follow: false },
};

// Auth-gated segment: the client-side OverwatchGuard swaps {children} for a
// skeleton/"Restricted" screen during prerender, so this page is intentionally
// not in the render tree until the session check passes. Opts out of
// instant-navigation validation: nextjs.org/docs/messages/instant-unrendered-segment
export const instant = false;

export default function OverwatchAuditPage() {
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-slate-100">
          Audit log
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Failover and reconciliation events — every provider hop, refusal, and
          cooldown, newest first.
        </p>
      </header>
      <AuditTable />
    </div>
  );
}
