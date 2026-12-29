import { Suspense } from "react";
import type { Metadata } from "next";
import { AppShell } from "@/components/dashboard/app-shell";
import { DepositSuccessPanel } from "@/components/deposit/deposit-success-panel";

export const metadata: Metadata = {
  title: "Deposit status — AllOTP",
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export default function DepositSuccessPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Cache Components: searchParams is a request-time API, so the subtree
  // that reads it sits behind a Suspense boundary (streamed, not prerendered).
  return (
    <Suspense fallback={null}>
      <DepositSuccessContent searchParams={searchParams} />
    </Suspense>
  );
}

async function DepositSuccessContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  // The checkout redirect may carry either reference; prefer the deposit id.
  const depositId =
    firstParam(params.deposit_id) ?? firstParam(params.checkout_id) ?? null;

  return (
    <AppShell maxWidthClass="max-w-xl">
      <div className="rounded-2xl border border-border bg-card px-5 py-10 md:px-8">
        <DepositSuccessPanel depositId={depositId} />
      </div>
    </AppShell>
  );
}