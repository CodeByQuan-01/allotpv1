"use client";

import Link from "next/link";
import { Receipt } from "@phosphor-icons/react";
import { AppShell, PageLoading } from "@/components/dashboard/app-shell";
import { useSessionGuard } from "@/components/dashboard/use-session-guard";
import { useDeposits } from "@/components/wallet/use-deposits";
import { DepositStatusBadge } from "@/components/wallet/deposit-status-badge";
import { MockedChip } from "@/components/dashboard/mocked-note";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatKobo } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Deposit history table backed by GET /api/deposits. While that API is
 * being wired (404 → mock) the empty state explains it's coming soon and a
 * "Demo data" chip marks the placeholder.
 */
export default function DepositHistoryPage() {
  const { loading } = useSessionGuard("/deposit/history");
  const deposits = useDeposits();

  if (loading) return <PageLoading />;

  return (
    <AppShell backHref="/wallet" backLabel="Wallet" maxWidthClass="max-w-3xl">
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
              Deposit history
              {deposits.mocked && <MockedChip label="Demo data" />}
            </h1>
            <p className="text-sm text-muted-foreground">
              Every top-up you&apos;ve made, newest first.
            </p>
          </div>
          <Link
            href="/deposit"
            className={cn(
              buttonVariants(),
              "h-10 rounded-lg bg-[#2563EB] px-5 font-medium text-white hover:bg-[#1d4ed8]",
            )}
          >
            New deposit
          </Link>
        </header>

        {deposits.loading ? (
          <div className="space-y-2 rounded-xl border border-border bg-card p-4">
            <div className="h-4 w-full animate-pulse rounded bg-muted" />
            <div className="h-4 w-5/6 animate-pulse rounded bg-muted" />
            <div className="h-4 w-4/6 animate-pulse rounded bg-muted" />
          </div>
        ) : deposits.error ? (
          <div className="rounded-xl border border-border bg-card p-5">
            <p role="alert" className="text-sm text-destructive">
              {deposits.error}
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={deposits.retry}
            >
              Try again
            </Button>
          </div>
        ) : deposits.deposits.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card/60 p-8 text-center">
            <Receipt
              size={28}
              weight="duotone"
              className="mx-auto text-muted-foreground/60"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium">No deposits yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Your deposit history will appear here once you add money to your
              wallet.
            </p>
            <Link
              href="/deposit"
              className={cn(
                buttonVariants(),
                "mt-4 h-10 rounded-lg bg-[#2563EB] px-5 font-medium text-white hover:bg-[#1d4ed8]",
              )}
            >
              Make your first deposit
            </Link>
            {deposits.mocked && (
              <p className="mt-3 text-xs text-muted-foreground">
                Deposit history API is being wired — coming soon.
              </p>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Date</TableHead>
                  <TableHead scope="col" className="text-right">
                    Amount
                  </TableHead>
                  <TableHead scope="col">Status</TableHead>
                  <TableHead scope="col" className="text-right">
                    Fee
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deposits.deposits.map((deposit) => (
                  <TableRow key={deposit.id}>
                    <TableCell className="font-mono tabular-nums">
                      {new Date(deposit.createdAt).toLocaleString("en-NG", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {formatKobo(deposit.amountKobo)}
                    </TableCell>
                    <TableCell>
                      <DepositStatusBadge status={deposit.status} />
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {deposit.gatewayFeeKobo != null
                        ? formatKobo(deposit.gatewayFeeKobo)
                        : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </AppShell>
  );
}