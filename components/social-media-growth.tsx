import Link from "next/link";
import {
  ArrowRightIcon,
  InstagramLogoIcon,
  TiktokLogoIcon,
  TrendUpIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { getSmmCatalog } from "@/lib/catalog-smm";
import type { SmmCatalogItem } from "@/lib/catalog-types";
import { formatKobo } from "@/lib/format";
import { smmMetricLabel } from "@/lib/smm-validation";

const COUNT_FORMAT = new Intl.NumberFormat("en-NG");

function formatCount(value: number): string {
  return COUNT_FORMAT.format(value);
}

/**
 * Landing-page SMM showcase. Server-rendered from the SAME curated catalog
 * (`getSmmCatalog`) and pricing resolver that `/smm` and
 * `POST /api/smm-orders` use, so the "from" prices shown here are exactly the
 * prices charged at the minimum quantity. Anonymized: only service name,
 * platform, quantity range, and the final naira price — never panel/provider
 * names or upstream rates.
 *
 * The card CTA links to the real order page (`/smm/order?service=<id>`);
 * there is no simulated "live total" on this surface.
 */
export async function SocialMediaGrowth() {
  let catalog;
  try {
    catalog = await getSmmCatalog();
  } catch {
    return <LandingLoadError />;
  }

  const items = catalog.items;

  return (
    <div className="relative w-full bg-white text-[#0F172A] antialiased">
      {/* Subtle radial ambient wash */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 80% 50% at 50% -10%, rgba(219,234,254,0.75) 0%, rgba(219,234,254,0.18) 45%, rgba(255,255,255,0) 76%)",
        }}
        aria-hidden="true"
      />

      <main className="relative z-10 mx-auto max-w-6xl px-5 py-14 sm:px-6 sm:py-16 lg:px-8">
        <div className="mb-4 inline-flex items-center rounded-full border border-[#BFDBFE] bg-[#DBEAFE] px-3.5 py-1.5 text-xs font-bold tracking-wide text-[#2563EB]">
          Social media growth
        </div>

        <header className="mb-8 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <div className="max-w-xl">
            <h2 className="text-[2.1rem] font-extrabold leading-[1.12] tracking-tight text-[#0F172A] sm:text-[2.5rem]">
              Grow your socials
            </h2>
            <p className="mt-2.5 text-[0.98rem] leading-relaxed text-[#0F172A]/65">
              Followers, likes, and views delivered to your link. Paid from your
              naira wallet, with automatic refunds on partial delivery.
            </p>
          </div>

          <Link
            href="/smm"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#2563EB] px-4 py-2 text-sm font-bold text-white shadow-[0_6px_16px_-6px_rgba(37,99,235,0.55)] transition-all hover:bg-[#2563EB]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
          >
            <span>View all SMM services</span>
            <span aria-hidden="true">→</span>
          </Link>
        </header>

        {items.length === 0 ? (
          <LandingEmpty />
        ) : (
          <ul
            className="grid grid-cols-1 items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-3"
            aria-label="Available social media growth services"
          >
            {items.map((item) => (
              <li key={item.id} className="h-full">
                <SmmLandingCard item={item} />
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

function SmmLandingCard({ item }: { item: SmmCatalogItem }) {
  const priceKobo = item.orderable ? item.priceAtMinKobo : null;
  const href = `/smm/order?service=${encodeURIComponent(item.id)}`;
  const platformLabel = smmMetricLabel(item.metric);

  return (
    <article className="group flex h-full flex-col rounded-2xl border border-[#BFDBFE] bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(37,99,235,0.14)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB] hover:shadow-[0_6px_14px_rgba(15,23,42,0.05),0_20px_36px_-14px_rgba(37,99,235,0.26)]">
      <div className="mb-5 flex items-center gap-3.5">
        <PlatformMark metric={item.metric} />
        <div className="min-w-0">
          <h3 className="text-[1.1rem] font-bold leading-snug tracking-tight text-[#0F172A]">
            {item.serviceName}
          </h3>
          <p className="text-xs font-medium text-[#0F172A]/55">
            {platformLabel}
          </p>
        </div>
      </div>

      <div className="mb-4 flex items-center">
        <span
          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11.5px] font-bold leading-none ${
            item.tier === "premium"
              ? "border-[#BFDBFE] bg-[#DBEAFE] text-[#2563EB]"
              : "border-[#BFDBFE] bg-white text-[#0F172A]"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              item.tier === "premium" ? "bg-[#2563EB]" : "bg-[#0F172A]"
            }`}
            aria-hidden="true"
          />
          {item.tier === "premium" ? "Premium" : "Standard"}
        </span>
      </div>

      <div className="mt-auto flex flex-col gap-3.5 border-t border-[#DBEAFE] pt-4">
        {priceKobo !== null ? (
          <>
            <div className="flex items-baseline gap-2">
              <span className="text-[1.75rem] font-extrabold leading-none tracking-tight text-[#0F172A] tabular-nums">
                {formatKobo(priceKobo)}
              </span>
              <span className="text-xs font-semibold text-[#0F172A]/50">
                from · {formatCount(item.minQuantity)} units
              </span>
            </div>
            <p className="text-[11px] text-[#0F172A]/50 tabular-nums">
              Up to {formatCount(item.maxQuantity)} units per order
            </p>
          </>
        ) : (
          <p className="text-sm font-medium text-[#0F172A]/60">
            Not available for ordering right now
          </p>
        )}

        {priceKobo !== null ? (
          <Link
            href={href}
            className="mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#2563EB] bg-[#2563EB] px-4 text-sm font-bold text-white shadow-[0_1px_2px_rgba(15,23,42,0.06),0_6px_16px_-6px_rgba(37,99,235,0.45)] transition-all duration-200 hover:bg-[#2563EB]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
          >
            <span>Order</span>
            <ArrowRightIcon
              size={15}
              weight="bold"
              aria-hidden="true"
              className="transition-transform duration-200 group-hover:translate-x-1"
            />
            <span className="sr-only"> {item.serviceName}</span>
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="mt-1 inline-flex h-11 w-full cursor-not-allowed items-center justify-center rounded-xl border border-[#BFDBFE] bg-slate-50 px-4 text-sm font-bold text-[#0F172A]/40"
          >
            Order
          </span>
        )}
      </div>
    </article>
  );
}

/** Server-safe brand mark per platform. */
function PlatformMark({ metric }: { metric: string }) {
  const base =
    "inline-flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl text-white shadow-[0_6px_16px_-4px_rgba(15,23,42,0.22)]";

  if (metric.startsWith("instagram")) {
    return (
      <span
        className={`${base} bg-[linear-gradient(45deg,#F58529,#DD2A7B,#8134AF,#515BD4)]`}
        aria-hidden="true"
      >
        <InstagramLogoIcon size={26} weight="fill" />
      </span>
    );
  }
  if (metric.startsWith("tiktok")) {
    return (
      <span className={`${base} bg-black`} aria-hidden="true">
        <TiktokLogoIcon size={26} weight="fill" />
      </span>
    );
  }
  return (
    <span
      className={`${base} bg-[#2563EB]`}
      aria-hidden="true"
      title={smmMetricLabel(metric)}
    >
      <TrendUpIcon size={26} weight="duotone" />
    </span>
  );
}

function LandingEmpty() {
  return (
    <section
      aria-labelledby="smm-landing-empty"
      className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#BFDBFE] bg-[#DBEAFE]/20 px-6 py-14 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-[#DBEAFE] text-[#2563EB]">
        <TrendUpIcon size={24} weight="duotone" aria-hidden="true" />
      </span>
      <h3
        id="smm-landing-empty"
        className="mt-4 text-base font-bold text-[#0F172A]"
      >
        Services are being added…
      </h3>
      <p className="mx-auto mt-1.5 max-w-sm text-sm text-[#0F172A]/65">
        We&apos;re adding social media growth services. Please check back
        shortly.
      </p>
    </section>
  );
}

function LandingLoadError() {
  return (
    <section
      role="alert"
      aria-labelledby="smm-landing-error"
      className="mx-auto flex max-w-6xl flex-col items-center justify-center rounded-2xl border border-[#BFDBFE] bg-white px-6 py-14 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
        <WarningCircleIcon size={24} weight="duotone" aria-hidden="true" />
      </span>
      <h3
        id="smm-landing-error"
        className="mt-4 text-base font-bold text-[#0F172A]"
      >
        We couldn&apos;t load the catalog
      </h3>
      <p className="mx-auto mt-1.5 max-w-sm text-sm text-[#0F172A]/65">
        Something went wrong on our side. Please refresh this page to try
        again.
      </p>
    </section>
  );
}

/** Landing skeleton shown while the request-time catalog streams in. */
export function SocialMediaGrowthSkeleton() {
  return (
    <div className="mx-auto max-w-6xl px-5 py-14 sm:px-6 lg:px-8">
      <div className="mb-8 h-10 w-40 animate-pulse rounded-full bg-[#DBEAFE] motion-reduce:animate-none" />
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="h-64 animate-pulse rounded-2xl border border-[#BFDBFE] bg-white motion-reduce:animate-none"
          />
        ))}
      </div>
    </div>
  );
}