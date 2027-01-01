import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeftIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { StorefrontShell } from "@/components/storefront/shell";
import { SmmOrderForm } from "@/components/smm/smm-order-form";
import { getSmmCatalog } from "@/lib/catalog-smm";

export const metadata: Metadata = {
  title: "Order SMM growth — AllOTP",
  description:
    "Order social media growth from your AllOTP naira wallet. Choose a service, paste your link, and pick a quantity.",
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export default function SmmOrderPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <StorefrontShell
      active="smm"
      backHref="/smm"
      backLabel="All SMM services"
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-6">
        <header className="space-y-1.5">
          <h1
            id="smm-order-heading"
            className="text-2xl font-semibold tracking-tight"
          >
            Order social media growth
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Choose a service, paste your link, and set a quantity. Paid from
            your naira wallet.
          </p>
        </header>

        <Suspense fallback={<OrderFormSkeleton />}>
          <SmmOrderContent searchParams={searchParams} />
        </Suspense>
      </div>
    </StorefrontShell>
  );
}

async function SmmOrderContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const initialServiceId = firstParam(params.service);
  const catalog = await getSmmCatalog();
  const orderable = catalog.items.filter((item) => item.orderable);
  const pricing = catalog.pricing;

  if (!pricing || orderable.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 text-center md:p-8">
        <WarningCircleIcon
          size={28}
          weight="duotone"
          className="mx-auto text-amber-500"
          aria-hidden="true"
        />
        <h2 className="mt-3 text-base font-semibold tracking-tight">
          Ordering is temporarily unavailable
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">
          SMM ordering isn&apos;t available right now. Please check back
          shortly — your wallet balance is safe and no order has been placed.
        </p>
        <Link
          href="/smm"
          className="mt-5 inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] px-5 text-sm font-medium text-white transition-colors hover:bg-[#1d4ed8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
        >
          <ArrowLeftIcon size={14} weight="bold" aria-hidden="true" />
          Back to all SMM services
        </Link>
      </div>
    );
  }

  return (
    <SmmOrderForm
      items={orderable}
      pricing={pricing}
      initialServiceId={initialServiceId}
    />
  );
}

function OrderFormSkeleton() {
  return (
    <div
      className="rounded-xl border border-border bg-card p-5 md:p-6"
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">Loading order form…</span>
      <div className="space-y-5" aria-hidden="true">
        <div className="space-y-2">
          <div className="h-3.5 w-16 animate-pulse rounded bg-muted" />
          <div className="h-11 w-full animate-pulse rounded-lg bg-muted" />
          <div className="h-3 w-48 animate-pulse rounded bg-muted" />
        </div>
        <div className="space-y-2">
          <div className="h-3.5 w-24 animate-pulse rounded bg-muted" />
          <div className="h-3 w-64 animate-pulse rounded bg-muted" />
          <div className="h-11 w-full animate-pulse rounded-lg bg-muted" />
        </div>
        <div className="space-y-2">
          <div className="h-3.5 w-20 animate-pulse rounded bg-muted" />
          <div className="h-3 w-36 animate-pulse rounded bg-muted" />
          <div className="h-11 w-full animate-pulse rounded-lg bg-muted" />
        </div>
        <div className="h-28 w-full animate-pulse rounded-xl bg-muted" />
        <div className="h-11 w-full animate-pulse rounded-lg bg-muted" />
      </div>
    </div>
  );
}
