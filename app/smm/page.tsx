import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  LinkIcon,
  ListChecksIcon,
  PackageIcon,
  ShieldCheckIcon,
  TrendUpIcon,
} from "@phosphor-icons/react/dist/ssr";
import { StorefrontShell } from "@/components/storefront/shell";
import { SmmServiceCard } from "@/components/smm/smm-service-card";
import { getSmmCatalog } from "@/lib/catalog-smm";

export const metadata: Metadata = {
  title: "SMM growth services — AllOTP",
  description:
    "Social media growth paid from your AllOTP naira wallet. Fixed quantities, live naira prices, and automatic refunds on partial delivery.",
};

const RULES = [
  {
    icon: LinkIcon,
    title: "Strict https:// links only",
    body: "Paste the full public link to the profile, post, or channel. Links must start with https:// and match the platform.",
  },
  {
    icon: ListChecksIcon,
    title: "One active order per link",
    body: "You can't have overlapping active orders for the same link and service. Wait for the current order to finish before ordering again.",
  },
  {
    icon: PackageIcon,
    title: "Fixed quantity — no drip-feed",
    body: "Each order delivers the full quantity you choose. Spread-out drip-feed delivery isn't offered.",
  },
  {
    icon: ShieldCheckIcon,
    title: "Paid from your naira wallet",
    body: "The full price is held when you order. If delivery is partial or fails, the undelivered share is refunded to your wallet automatically.",
  },
] as const;

export default function SmmPage() {
  return (
    <StorefrontShell active="smm">
      <div className="space-y-8">
        <header className="space-y-3">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-[#2563EB]/20 bg-[#EFF6FF] px-2.5 py-1 text-xs font-medium text-[#1D4ED8]">
            <TrendUpIcon size={14} weight="bold" aria-hidden="true" />
            Social media growth
          </p>
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
            Social media growth
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Social media growth — paid from your naira wallet. Real progress,
            automatic refunds on partial delivery.
          </p>
        </header>

        <section
          aria-labelledby="smm-rules-heading"
          className="rounded-xl border border-border bg-card p-5"
        >
          <h2
            id="smm-rules-heading"
            className="text-sm font-semibold tracking-tight"
          >
            Before you order
          </h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2">
            {RULES.map((rule) => (
              <li key={rule.title} className="flex items-start gap-3">
                <span
                  className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground"
                  aria-hidden="true"
                >
                  <rule.icon size={16} weight="duotone" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {rule.title}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    {rule.body}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <Suspense fallback={<CatalogSkeleton />}>
          <SmmCatalog />
        </Suspense>
      </div>
    </StorefrontShell>
  );
}

async function SmmCatalog() {
  const catalog = await getSmmCatalog();
  const available = catalog.items.filter(
    (item) => item.orderable && item.priceAtMinKobo !== null,
  );
  const unavailable = catalog.items.filter(
    (item) => !(item.orderable && item.priceAtMinKobo !== null),
  );

  return (
    <div className="space-y-8">
      <section aria-labelledby="smm-services-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="smm-services-heading"
            className="text-lg font-semibold tracking-tight"
          >
            Available services
          </h2>
          {available.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {available.length}{" "}
              {available.length === 1 ? "service" : "services"} · prices in ₦
            </p>
          )}
        </div>

        {available.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card/60 p-8 text-center">
            <TrendUpIcon
              size={28}
              weight="duotone"
              className="mx-auto text-muted-foreground/60"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium">
              No SMM services available right now
            </p>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
              We&apos;re refreshing our growth catalog. Check back shortly, or
              browse OTP services in the meantime.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/services"
                className="inline-flex h-10 items-center justify-center rounded-lg bg-[#2563EB] px-4 text-sm font-medium text-white transition-colors hover:bg-[#1d4ed8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
              >
                Browse OTP services
              </Link>
              <Link
                href="/orders"
                className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-[#0F172A] transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
              >
                View my orders
              </Link>
            </div>
          </div>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {available.map((item) => (
              <li key={item.id} className="flex">
                <SmmServiceCard item={item} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {unavailable.length > 0 && (
        <section aria-labelledby="smm-unavailable-heading" className="space-y-4">
          <h2
            id="smm-unavailable-heading"
            className="text-sm font-semibold tracking-tight text-muted-foreground"
          >
            Currently unavailable
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {unavailable.map((item) => (
              <li key={item.id} className="flex">
                <SmmServiceCard item={item} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs text-muted-foreground">
        Already ordered? Track delivery and refunds under{" "}
        <Link
          href="/orders"
          className="font-medium text-[#2563EB] underline underline-offset-2 hover:text-[#1d4ed8]"
        >
          Orders
        </Link>
        .
      </p>
    </div>
  );
}

function CatalogSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading SMM services…</span>
      <div className="h-5 w-40 animate-pulse rounded bg-muted" aria-hidden="true" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <div
            key={index}
            className="rounded-xl border border-border bg-card p-5"
          >
            <div className="flex items-center gap-2.5">
              <div className="size-9 animate-pulse rounded-lg bg-muted" />
              <div className="space-y-1.5">
                <div className="h-2.5 w-16 animate-pulse rounded bg-muted" />
                <div className="h-3.5 w-28 animate-pulse rounded bg-muted" />
              </div>
            </div>
            <div className="mt-4 h-3 w-36 animate-pulse rounded bg-muted" />
            <div className="mt-2.5 h-5 w-44 animate-pulse rounded-full bg-muted" />
            <div className="mt-5 border-t border-border pt-4">
              <div className="h-2.5 w-10 animate-pulse rounded bg-muted" />
              <div className="mt-1.5 h-5 w-24 animate-pulse rounded bg-muted" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
