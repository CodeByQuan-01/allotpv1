"use client";

import Link from "next/link";
import { Receipt } from "@phosphor-icons/react";
import { AppShell, PageLoading } from "@/components/dashboard/app-shell";
import { useSessionGuard } from "@/components/dashboard/use-session-guard";
import { useWallet } from "@/components/dashboard/use-wallet";
import { useDeposits } from "@/components/wallet/use-deposits";
import { WalletSummaryCard } from "@/components/dashboard/wallet-summary-card";
import { DepositStatusBadge } from "@/components/wallet/deposit-status-badge";
import { formatKobo } from "@/lib/format";

/**
 * Full balance view: available (big) + held, deposit CTA, and a recent
 * transactions section backed by GET /api/deposits (mock fallback with an
 * honest "coming soon" note while that API is being wired).
 */
export default function WalletPage() {
  const { session, loading } = useSessionGuard("/wallet");
  const wallet = useWallet();
  const deposits = useDeposits();

  if (loading) return <PageLoading />;

  const recent = deposits.deposits.slice(0, 5);

  return (
    <AppShell backHref="/dashboard" backLabel="Dashboard" maxWidthClass="max-w-2xl">
      <div className="space-y-8">
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Wallet</h1>
          <p className="text-sm text-muted-foreground">
            {session?.user?.email ?? "Your AllOTP balance"}
          </p>
        </header>

        <WalletSummaryCard
          wallet={wallet.wallet}
          mocked={wallet.mocked}
          loading={wallet.loading}
          error={wallet.error}
          onRetry={wallet.retry}
          variant="full"
        />

        <section aria-labelledby="recent-transactions-heading">
          <div className="flex items-baseline justify-between gap-4">
            <h2
              id="recent-transactions-heading"
              className="text-sm font-semibold tracking-tight"
            >
              Recent transactions
            </h2>
            <Link
              href="/deposit/history"
              className="text-xs font-medium text-[#2563EB] underline-offset-2 hover:underline"
            >
              View all
            </Link>
          </div>

          {deposits.loading ? (
            <div className="mt-3 space-y-2 rounded-xl border border-border bg-card p-4">
              <div className="h-4 w-40 animate-pulse rounded bg-muted" />
              <div className="h-4 w-56 animate-pulse rounded bg-muted" />
            </div>
          ) : deposits.error ? (
            <div className="mt-3 rounded-xl border border-border bg-card p-4">
              <p role="alert" className="text-sm text-destructive">
                {deposits.error}
              </p>
              <button
                type="button"
                onClick={deposits.retry}
                className="mt-2 text-xs font-medium text-[#2563EB] underline-offset-2 hover:underline"
              >
                Try again
              </button>
            </div>
          ) : recent.length === 0 ? (
            <div className="mt-3 rounded-xl border border-dashed border-border bg-card/60 p-6 text-center">
              <Receipt
                size={24}
                weight="duotone"
                className="mx-auto text-muted-foreground/60"
                aria-hidden="true"
              />
              <p className="mt-2 text-sm font-medium">No transactions yet</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Deposits you make will appear here.{" "}
                <Link
                  href="/deposit"
                  className="font-medium text-[#2563EB] underline underline-offset-2 hover:text-[#1d4ed8]"
                >
                  Make your first deposit
                </Link>
                .
              </p>
              {deposits.mocked && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Deposit history API is being wired — coming soon.
                </p>
              )}
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-card">
              {recent.map((deposit) => (
                <li
                  key={deposit.id}
                  className="flex items-center justify-between gap-4 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-sm font-medium tabular-nums">
                      {formatKobo(deposit.amountKobo)}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {new Date(deposit.createdAt).toLocaleString("en-NG", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </p>
                  </div>
                  <DepositStatusBadge status={deposit.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AppShell>
  );
}