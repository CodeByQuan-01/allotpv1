"use client";

import Link from "next/link";
import { AppShell, PageLoading } from "@/components/dashboard/app-shell";
import { useSessionGuard } from "@/components/dashboard/use-session-guard";
import { useWallet } from "@/components/dashboard/use-wallet";
import { WalletSummaryCard } from "@/components/dashboard/wallet-summary-card";
import { QuickActions } from "@/components/dashboard/quick-actions";

// Confirm this route matches your App Router structure before shipping
const TRANSACTIONS_ROUTE = "/dashboard/transactions";

/**
 * Post-signin user dashboard. Client-side auth guard (same pattern as /account):
 * no session → /sign-in?callbackURL=/dashboard.
 */
export default function DashboardPage() {
  const { loading } = useSessionGuard("/dashboard");
  const wallet = useWallet();

  if (loading) return <PageLoading />;

  return (
    <AppShell>
      <div className="space-y-8">
        {/* Hero balance banner with overlapping service grid */}
        <section aria-label="Wallet and services" className="relative">
          <div className="relative overflow-hidden rounded-2xl bg-[#2563EB] px-6 pb-24 pt-6 text-white shadow-sm sm:px-8 sm:pb-28 sm:pt-7">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "radial-gradient(65% 120% at 85% 10%, rgba(191, 219, 254, 0.24) 0%, rgba(37, 99, 235, 0) 60%), radial-gradient(45% 90% at 15% 100%, rgba(15, 23, 42, 0.14) 0%, rgba(37, 99, 235, 0) 70%)",
              }}
            />
            <div className="relative z-10">
              <WalletSummaryCard
                wallet={wallet.wallet}
                mocked={wallet.mocked}
                loading={wallet.loading}
                error={wallet.error}
                onRetry={wallet.retry}
              />
            </div>
          </div>

          <div className="relative z-10 -mt-16 px-4 sm:-mt-20 sm:px-6">
            <div className="rounded-2xl border border-border bg-card p-3 shadow-lg shadow-slate-900/5 sm:p-4">
              <QuickActions />
            </div>
          </div>
        </section>

        {/* Recent activity table */}
        <section aria-labelledby="recent-activity-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <h2
              id="recent-activity-heading"
              className="text-xs font-semibold uppercase tracking-wider text-foreground"
            >
              Recent Activity
            </h2>
            <Link
              href={TRANSACTIONS_ROUTE}
              className="rounded-sm text-xs font-semibold uppercase tracking-wider text-[#2563EB] transition-colors hover:text-[#1d4ed8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              View All
            </Link>
          </div>

          <div className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left">
                <thead>
                  <tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-foreground/80">
                    <th scope="col" className="px-6 py-3.5">
                      Service
                    </th>
                    <th scope="col" className="px-6 py-3.5">
                      Transaction ID
                    </th>
                    <th scope="col" className="px-6 py-3.5">
                      Date
                    </th>
                    <th scope="col" className="px-6 py-3.5">
                      Amount
                    </th>
                    <th scope="col" className="px-6 py-3.5 text-right">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td
                      colSpan={5}
                      className="px-6 py-14 text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      No Recent Activity
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}