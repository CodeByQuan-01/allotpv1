import Link from "next/link";
import {
  ChatCircleDotsIcon,
  DeviceMobileIcon,
  DeviceMobileSlashIcon,
  MapPinIcon,
  ShieldCheckIcon,
  WalletIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { OtpCatalogItem } from "@/lib/catalog-types";
import { formatKobo } from "@/lib/format";
import { BuyNumberPanel } from "@/components/catalog/buy-number-panel";

const BULLET_ICON_CLASS =
  "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#2563EB]";

/**
 * Server-rendered service detail body. Only customer-safe catalog fields are
 * rendered: display name, country label, and the resolved naira price.
 */
export function ServiceDetail({ item }: { item: OtpCatalogItem }) {
  const priceKobo = item.priceKobo;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
      <div className="min-w-0 space-y-6">
        <header className="rounded-xl border border-border bg-card p-5 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-4">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#2563EB]">
                <DeviceMobileIcon size={26} weight="duotone" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground md:text-3xl">
                  {item.displayName}
                </h1>
                <p className="mt-1.5 flex items-center gap-1.5 text-sm text-muted-foreground">
                  <MapPinIcon
                    size={15}
                    weight="regular"
                    className="shrink-0"
                    aria-hidden="true"
                  />
                  {item.countryLabel}
                </p>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-1 text-xs font-medium text-[#1D4ED8]">
              <DeviceMobileIcon size={14} weight="duotone" aria-hidden="true" />
              One-time number
            </span>
          </div>

          <div className="mt-6 border-t border-border pt-5">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Price per number
            </p>
            {priceKobo !== null ? (
              <p className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-foreground">
                {formatKobo(priceKobo)}
              </p>
            ) : (
              <p className="mt-1.5 text-xl font-semibold text-muted-foreground">
                Unavailable
              </p>
            )}
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Held from your naira wallet when you buy · refunded automatically
              if no SMS arrives.
            </p>
          </div>
        </header>

        <section
          aria-labelledby="what-you-get-heading"
          className="rounded-xl border border-border bg-card p-5 md:p-6"
        >
          <h2
            id="what-you-get-heading"
            className="text-base font-semibold tracking-tight text-foreground"
          >
            What you get
          </h2>
          <ul className="mt-4 space-y-4">
            <li className="flex items-start gap-3">
              <span className={BULLET_ICON_CLASS}>
                <DeviceMobileIcon
                  size={18}
                  weight="duotone"
                  aria-hidden="true"
                />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  A number for one SMS verification
                </p>
                <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                  Use it to receive the verification code for {item.displayName}.
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3">
              <span className={BULLET_ICON_CLASS}>
                <ChatCircleDotsIcon
                  size={18}
                  weight="duotone"
                  aria-hidden="true"
                />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  OTP appears in Orders
                </p>
                <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                  As soon as the SMS arrives, the code shows up on your Orders
                  page.
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3">
              <span className={BULLET_ICON_CLASS}>
                <ShieldCheckIcon
                  size={18}
                  weight="duotone"
                  aria-hidden="true"
                />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  Auto-refund if no SMS arrives
                </p>
                <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                  If a code can&apos;t be delivered, the held amount returns to
                  your wallet automatically.
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3">
              <span className={BULLET_ICON_CLASS}>
                <WalletIcon size={18} weight="duotone" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  Pay from your naira wallet
                </p>
                <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                  No card needed — the amount is held when you place your order.
                </p>
              </div>
            </li>
          </ul>
        </section>
      </div>

      <aside aria-label="Purchase" className="lg:sticky lg:top-6">
        <BuyNumberPanel
          serviceKey={item.serviceKey}
          serviceName={item.displayName}
          countryLabel={item.countryLabel}
          priceKobo={item.priceKobo}
        />
      </aside>
    </div>
  );
}

/** Inline not-found state for an unknown or inactive service key. */
export function ServiceNotFound() {
  return (
    <div className="mx-auto max-w-md rounded-2xl border border-border bg-card px-6 py-12 text-center">
      <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <DeviceMobileSlashIcon size={28} weight="duotone" aria-hidden="true" />
      </span>
      <h1 className="mt-4 text-xl font-semibold tracking-tight text-foreground">
        Service not found
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        This verification service doesn&apos;t exist or is no longer available.
        Browse the catalog to find another app.
      </p>
      <Link
        href="/services"
        className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-[#2563EB] px-5 text-sm font-medium text-white transition-colors hover:bg-[#1d4ed8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] motion-reduce:transition-none"
      >
        Browse all services
      </Link>
    </div>
  );
}

/** Friendly failure state when the detail query itself fails. */
export function ServiceLoadError() {
  return (
    <div
      role="alert"
      className="mx-auto max-w-md rounded-2xl border border-border bg-card px-6 py-12 text-center"
    >
      <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-amber-50 text-amber-600">
        <WarningCircleIcon size={28} weight="duotone" aria-hidden="true" />
      </span>
      <h1 className="mt-4 text-xl font-semibold tracking-tight text-foreground">
        We couldn&apos;t load this service
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        Something went wrong on our side. Please try again shortly or head back
        to the catalog.
      </p>
      <Link
        href="/services"
        className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-[#2563EB] px-5 text-sm font-medium text-white transition-colors hover:bg-[#1d4ed8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] motion-reduce:transition-none"
      >
        Back to all services
      </Link>
    </div>
  );
}
