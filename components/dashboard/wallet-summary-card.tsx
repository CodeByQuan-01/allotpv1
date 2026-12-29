"use client";

import Link from "next/link";
import { PlusCircle } from "@phosphor-icons/react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Wallet } from "@/lib/api-client";
import { formatKobo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { MockedChip, MockedNote } from "@/components/dashboard/mocked-note";

const PRIMARY_CTA_CLASS = cn(
  buttonVariants(),
  "h-10 rounded-lg bg-[#2563EB] px-5 font-medium text-white hover:bg-[#1d4ed8]",
);

/**
 * Balance card shared by the dashboard (compact) and the wallet page
 * (full). Handles its own loading/error/retry states; the mocked flag adds
 * a subtle chip (and a note on the full variant) when the wallet API
 * isn't live yet.
 */
export function WalletSummaryCard({
  wallet,
  mocked,
  loading,
  error,
  onRetry,
  variant = "compact",
}: {
  wallet: Wallet | null;
  mocked: boolean;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  variant?: "compact" | "full";
}) {
  const full = variant === "full";

  if (loading) {
    return (
      <Card className="[--card-spacing:--spacing(5)]">
        <CardHeader>
          <CardTitle className="text-muted-foreground">Available balance</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className={cn("rounded-md", full ? "h-10 w-48" : "h-8 w-40")} />
          <Skeleton className="h-4 w-32 rounded-md" />
          <Skeleton className="h-10 w-36 rounded-lg" />
        </CardContent>
      </Card>
    );
  }

  if (error || !wallet) {
    return (
      <Card className="[--card-spacing:--spacing(5)]">
        <CardHeader>
          <CardTitle className="text-muted-foreground">Available balance</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p role="alert" className="text-sm text-destructive">
            {error ?? "We couldn't load your balance."}
          </p>
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="[--card-spacing:--spacing(5)]">
      <CardHeader>
        <CardTitle className="text-muted-foreground">Available balance</CardTitle>
        <CardAction>
          {mocked && <MockedChip label="Demo data" />}
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <p
          className={cn(
            "font-mono font-semibold tabular-nums tracking-tight",
            full ? "text-4xl" : "text-2xl",
          )}
        >
          {formatKobo(wallet.availableKobo)}
        </p>
        <p className="text-xs text-muted-foreground">
          Held for pending orders:{" "}
          <span className="font-mono font-medium tabular-nums text-foreground">
            {formatKobo(wallet.heldKobo)}
          </span>
        </p>
        {mocked && full && (
          <MockedNote>
            The wallet API isn&apos;t live yet — showing placeholder balances.
            Your real balance updates after your first confirmed deposit.
          </MockedNote>
        )}
        <Link href="/deposit" className={PRIMARY_CTA_CLASS}>
          <PlusCircle size={16} weight="bold" aria-hidden="true" />
          Deposit
        </Link>
      </CardContent>
    </Card>
  );
}