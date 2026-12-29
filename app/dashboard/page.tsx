"use client";

import Link from "next/link";
import { Receipt } from "@phosphor-icons/react";
import { AppShell, PageLoading } from "@/components/dashboard/app-shell";
import { useSessionGuard } from "@/components/dashboard/use-session-guard";
import { useWallet } from "@/components/dashboard/use-wallet";
import { WalletSummaryCard } from "@/components/dashboard/wallet-summary-card";
import { QuickActions } from "@/components/dashboard/quick-actions";

/**
 * Post-signin hub. Client-side auth guard (same pattern as /account):
 * no session → /sign-in?callbackURL=/dashboard.
 */
export default function DashboardPage() {
  const { session, loading } = useSessionGuard("/dashboard");
  const wallet = useWallet();

  if (loading) return <PageLoading />;

  const firstName = session?.user?.name?.trim().split(/\s+/)[0];

  return (
    <AppShell>
      <div className="space-y-8">
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {firstName ? `Welcome back, ${firstName}` : "Welcome back"}
          </h1>
          <p className="text-sm text-muted-foreground">
            Here&apos;s your wallet at a glance.
          </p>
        </header>

        <WalletSummaryCard
          wallet={wallet.wallet}
          mocked={wallet.mocked}
          loading={wallet.loading}
          error={wallet.error}
          onRetry={wallet.retry}
        />

        <QuickActions />

        <section
          aria-labelledby="recent-activity-heading"
          className="rounded-xl border border-dashed border-border bg-card/60 p-6 text-center"
        >
          <h2 id="recent-activity-heading" className="sr-only">
            Recent activity
          </h2>
          <Receipt
            size={24}
            weight="duotone"
            className="mx-auto text-muted-foreground/60"
            aria-hidden="true"
          />
          <p className="mt-2 text-sm font-medium">No orders yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            When you buy numbers or services they&apos;ll show up here.{" "}
            <Link
              href="/#services"
              className="font-medium text-[#2563EB] underline underline-offset-2 hover:text-[#1d4ed8]"
            >
              Browse services
            </Link>
            .
          </p>
        </section>
      </div>
    </AppShell>
  );
}