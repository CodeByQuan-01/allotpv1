"use client";

import Link from "next/link";
import { PlusCircle, Wallet as WalletIcon } from "@phosphor-icons/react";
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

const HERO_CTA_CLASS = cn(
  buttonVariants({ variant: "ghost" }),
  "h-10 shrink-0 rounded-full border border-white/25 bg-white/15 px-5 font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/25 hover:text-white focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#2563EB]",
);

/**
 * Balance card shared by the dashboard (compact, designed for the #2563EB
 * hero banner) and the wallet page (full). Handles its own
 * loading/error/retry states; the mocked flag adds a subtle chip (and a note
 * on the full variant) when the wallet API isn't live yet.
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
    if (!full) {
      return (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2.5">
            <Skeleton className="h-4 w-32 rounded-md bg-white/20" />
            <Skeleton className="h-9 w-44 rounded-md bg-white/20" />
            <Skeleton className="h-3.5 w-48 rounded-md bg-white/15" />
          </div>
          <Skeleton className="h-10 w-36 shrink-0 rounded-full bg-white/20" />
        </div>
      );
    }

    return (
      <Card className="[--card-spacing:--spacing(5)]">
        <CardHeader>
          <CardTitle className="text-muted-foreground">Available balance</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-10 w-48 rounded-md" />
          <Skeleton className="h-4 w-32 rounded-md" />
          <Skeleton className="h-10 w-36 rounded-lg" />
        </CardContent>
      </Card>
    );
  }

  if (error || !wallet) {
    if (!full) {
      return (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-white/85">Available balance</p>
            <p role="alert" className="text-sm text-white">
              {error ?? "We couldn't load your balance."}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onRetry}
            className="h-9 shrink-0 rounded-full border border-white/30 bg-white/15 px-4 text-white hover:bg-white/25 hover:text-white focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#2563EB]"
          >
            Try again
          </Button>
        </div>
      );
    }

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

  if (!full) {
    return (
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <p className="text-sm font-medium text-white/85">Available balance</p>
            {mocked && <MockedChip label="Demo data" />}
          </div>
          <p className="text-3xl font-bold tabular-nums tracking-tight text-white sm:text-4xl">
            {formatKobo(wallet.availableKobo)}
          </p>
          <p className="text-xs text-blue-100/85">
            Held for pending orders:{" "}
            <span className="font-medium tabular-nums text-white">
              {formatKobo(wallet.heldKobo)}
            </span>
          </p>
        </div>

        <Link href="/deposit" className={HERO_CTA_CLASS}>
          <WalletIcon size={17} weight="regular" aria-hidden="true" />
          Fund Wallet
        </Link>
      </div>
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
        <p className="font-mono text-4xl font-semibold tabular-nums tracking-tight">
          {formatKobo(wallet.availableKobo)}
        </p>
        <p className="text-xs text-muted-foreground">
          Held for pending orders:{" "}
          <span className="font-mono font-medium tabular-nums text-foreground">
            {formatKobo(wallet.heldKobo)}
          </span>
        </p>
        {mocked && (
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