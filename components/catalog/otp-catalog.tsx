import Link from "next/link";
import {
  ArrowRightIcon,
  DeviceMobileIcon,
  DeviceMobileSlashIcon,
  MapPinIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { OtpCatalogItem } from "@/lib/catalog-types";
import { formatKobo } from "@/lib/format";

/**
 * Server-rendered OTP catalog grid. Anonymized customer view: only the app
 * name, country, and final naira price — no internal cost or provider data.
 */
export function OtpCatalog({ items }: { items: OtpCatalogItem[] }) {
  if (items.length === 0) {
    return <CatalogEmptyState />;
  }

  return (
    <section aria-labelledby="catalog-heading" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="catalog-heading"
          className="text-lg font-semibold tracking-tight text-foreground"
        >
          Available services
        </h2>
        <p className="text-xs text-muted-foreground">
          {items.length} {items.length === 1 ? "service" : "services"}
        </p>
      </div>

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <li key={item.serviceKey} className="h-full">
            <OtpServiceCard item={item} />
          </li>
        ))}
      </ul>

      <p className="text-xs text-muted-foreground">
        Prices in ₦ per number · refunded automatically if no SMS arrives.
      </p>
    </section>
  );
}

function OtpServiceCard({ item }: { item: OtpCatalogItem }) {
  const { displayName, countryLabel, serviceKey, priceKobo } = item;
  const href = `/services/${encodeURIComponent(serviceKey)}`;

  return (
    <article className="flex h-full flex-col rounded-xl border border-border bg-card p-5 transition-[border-color,box-shadow] hover:border-[#2563EB]/40 hover:shadow-sm motion-reduce:transition-none">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#2563EB]">
          <DeviceMobileIcon size={22} weight="duotone" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="text-base font-semibold tracking-tight text-foreground">
            {displayName}
          </h3>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
            <MapPinIcon
              size={13}
              weight="regular"
              className="shrink-0"
              aria-hidden="true"
            />
            <span className="truncate">{countryLabel}</span>
          </p>
        </div>
      </div>

      <div className="mt-5">
        {priceKobo !== null ? (
          <p className="flex items-baseline gap-1.5">
            <span className="font-mono text-xl font-semibold tabular-nums text-foreground">
              {formatKobo(priceKobo)}
            </span>
            <span className="text-xs text-muted-foreground">per number</span>
          </p>
        ) : (
          <p className="text-sm font-medium text-muted-foreground">
            Unavailable
          </p>
        )}
      </div>

      <div className="mt-auto pt-5">
        {priceKobo !== null ? (
          <Link
            href={href}
            className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] px-4 text-sm font-medium text-white transition-colors hover:bg-[#1d4ed8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] motion-reduce:transition-none"
          >
            Buy number
            <ArrowRightIcon size={15} weight="bold" aria-hidden="true" />
          </Link>
        ) : (
          <button
            type="button"
            disabled
            className="inline-flex h-10 w-full cursor-not-allowed items-center justify-center rounded-lg border border-border bg-muted px-4 text-sm font-medium text-muted-foreground opacity-70"
          >
            Buy number
          </button>
        )}
      </div>
    </article>
  );
}

function CatalogEmptyState() {
  return (
    <section
      aria-labelledby="catalog-empty-heading"
      className="rounded-xl border border-dashed border-border bg-card/60 px-6 py-12 text-center"
    >
      <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <DeviceMobileSlashIcon size={24} weight="duotone" aria-hidden="true" />
      </span>
      <h2
        id="catalog-empty-heading"
        className="mt-4 text-base font-semibold tracking-tight text-foreground"
      >
        Services are being added…
      </h2>
      <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
        We&apos;re adding verification numbers for popular apps. Please check
        back shortly.
      </p>
    </section>
  );
}

/** Friendly failure state when the catalog query itself fails. */
export function CatalogLoadError() {
  return (
    <section
      role="alert"
      aria-labelledby="catalog-error-heading"
      className="rounded-xl border border-border bg-card px-6 py-10 text-center"
    >
      <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
        <WarningCircleIcon size={24} weight="duotone" aria-hidden="true" />
      </span>
      <h2
        id="catalog-error-heading"
        className="mt-4 text-base font-semibold tracking-tight text-foreground"
      >
        We couldn&apos;t load the catalog
      </h2>
      <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
        Something went wrong on our side. Please refresh this page to try
        again.
      </p>
    </section>
  );
}
