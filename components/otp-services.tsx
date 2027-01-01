import Link from "next/link";
import {
  ArrowRightIcon,
  DeviceMobileIcon,
  InfoIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { getOtpCatalog } from "@/lib/catalog-otp";
import type { OtpCatalogItem } from "@/lib/catalog-types";
import { formatKobo } from "@/lib/format";

/**
 * Landing-page OTP showcase. Server-rendered from the SAME curated catalog
 * (`getOtpCatalog`) and pricing resolver that `/services` and
 * `POST /api/orders` use, so the naira prices shown here are exactly the
 * prices charged. Anonymized: only app name, country, internal tier, and the
 * final price — never provider names or upstream costs.
 *
 * The card CTA links to the real purchase page (`/services/<serviceKey>`);
 * there is no simulated/demo number flow on this surface.
 */
export async function OtpServices() {
  let items: OtpCatalogItem[];
  try {
    items = await getOtpCatalog();
  } catch {
    return <LandingLoadError />;
  }

  return (
    <div className="w-full overflow-x-hidden bg-white text-[#0F172A] antialiased">
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        {/* Hero banner */}
        <section
          className="mb-8 flex flex-col gap-4 rounded-2xl bg-[#2563EB] px-6 py-7 text-white shadow-[0_14px_32px_-12px_rgba(37,99,235,0.45)] sm:flex-row sm:items-center sm:justify-between sm:px-8 sm:py-8"
          aria-labelledby="otp-landing-title"
        >
          <div>
            <h2
              id="otp-landing-title"
              className="text-2xl font-extrabold tracking-tight sm:text-[2rem] sm:leading-tight"
            >
              Get a number for your OTP
            </h2>
            <p className="mt-1.5 max-w-xl text-sm font-medium text-white/90 sm:text-base">
              Temporary SMS numbers for app verification. Pay from your naira
              wallet — auto-refunded if no code arrives.
            </p>
          </div>
          <Link
            href="/services"
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 self-start rounded-full bg-white px-5 text-sm font-bold text-[#2563EB] shadow-sm transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#2563EB] sm:self-auto"
          >
            <span>View all services</span>
            <span aria-hidden="true">→</span>
          </Link>
        </section>

        {items.length === 0 ? (
          <LandingEmpty />
        ) : (
          <ul
            className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-4"
            aria-label="Available OTP verification services"
          >
            {items.map((item) => (
              <li key={item.serviceKey} className="h-full">
                <OtpLandingCard item={item} />
              </li>
            ))}
          </ul>
        )}

        <p className="mt-6 flex items-center gap-1.5 text-xs text-[#0F172A]/60">
          <InfoIcon size={14} weight="regular" aria-hidden="true" />
          Prices are per number and include all fees. Refunds return to your
          AllOTP wallet automatically.
        </p>
      </main>
    </div>
  );
}

function OtpLandingCard({ item }: { item: OtpCatalogItem }) {
  const { displayName, countryLabel, serviceKey, tier, priceKobo } = item;
  const href = `/services/${encodeURIComponent(serviceKey)}`;
  const available = priceKobo !== null;

  return (
    <article className="flex h-full flex-col rounded-2xl border border-[#BFDBFE] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB] hover:shadow-[0_14px_28px_-14px_rgba(37,99,235,0.28)]">
      <div className="flex items-center gap-3.5">
        <ServiceBrandIcon serviceKey={serviceKey} name={displayName} size={48} />
        <div className="min-w-0">
          <h3 className="truncate text-[0.98rem] font-bold leading-snug tracking-tight text-[#0F172A]">
            {displayName}
          </h3>
          <p className="text-xs font-medium text-[#0F172A]/60">
            {countryLabel}
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
            tier === "premium"
              ? "bg-[#DBEAFE] text-[#1D4ED8]"
              : "bg-slate-100 text-slate-600"
          }`}
        >
          {tier === "premium" ? "Premium" : "Standard"}
        </span>
        {available ? (
          <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
            Available
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-500">
            Unavailable
          </span>
        )}
      </div>

      <div className="mt-4 border-t border-[#DBEAFE] pt-4">
        {available ? (
          <p className="flex items-baseline gap-1.5">
            <span className="font-mono text-xl font-extrabold leading-none tracking-tight text-[#0F172A] tabular-nums">
              {formatKobo(priceKobo)}
            </span>
            <span className="text-xs font-semibold text-[#0F172A]/50">
              per number
            </span>
          </p>
        ) : (
          <p className="text-sm font-medium text-[#0F172A]/60">
            Not available right now
          </p>
        )}
      </div>

      <div className="mt-auto pt-4">
        {available ? (
          <Link
            href={href}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 text-sm font-bold text-white shadow-[0_6px_16px_-6px_rgba(37,99,235,0.45)] transition-all hover:bg-[#2563EB]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
          >
            <span>Get number</span>
            <ArrowRightIcon size={15} weight="bold" aria-hidden="true" />
            <span className="sr-only"> for {displayName}</span>
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="inline-flex h-11 w-full cursor-not-allowed items-center justify-center rounded-xl border border-[#BFDBFE] bg-slate-50 px-4 text-sm font-bold text-[#0F172A]/40"
          >
            Get number
          </span>
        )}
      </div>
    </article>
  );
}

function LandingEmpty() {
  return (
    <section
      aria-labelledby="otp-landing-empty"
      className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#BFDBFE] bg-[#DBEAFE]/20 px-6 py-14 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-[#DBEAFE] text-[#2563EB]">
        <DeviceMobileIcon size={24} weight="duotone" aria-hidden="true" />
      </span>
      <h3
        id="otp-landing-empty"
        className="mt-4 text-base font-bold text-[#0F172A]"
      >
        Services are being added…
      </h3>
      <p className="mx-auto mt-1.5 max-w-sm text-sm text-[#0F172A]/65">
        We&apos;re adding verification numbers for popular apps. Please check
        back shortly.
      </p>
    </section>
  );
}

function LandingLoadError() {
  return (
    <section
      role="alert"
      aria-labelledby="otp-landing-error"
      className="mx-auto flex max-w-6xl flex-col items-center justify-center rounded-2xl border border-[#BFDBFE] bg-white px-6 py-14 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
        <WarningCircleIcon size={24} weight="duotone" aria-hidden="true" />
      </span>
      <h3
        id="otp-landing-error"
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

/**
 * Server-safe brand marks for the curated OTP catalog. Deterministic inline
 * SVG (no hooks, no generated ids). Unknown keys fall back to a neutral
 * device glyph so new catalog rows never render blank.
 */
function ServiceBrandIcon({
  serviceKey,
  name,
  size = 48,
}: {
  serviceKey: string;
  name: string;
  size?: number;
}) {
  const style = { width: size, height: size };
  const wrapper =
    "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl shadow-[0_6px_16px_-6px_rgba(15,23,42,0.22)]";

  switch (serviceKey) {
    case "whatsapp":
      return (
        <span className={wrapper} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#25D366" />
            <path
              d="M24 11.5c-6.9 0-12.5 5.6-12.5 12.5 0 2.3.6 4.4 1.7 6.3L11.5 36.5l6.4-1.7c1.8 1 3.9 1.6 6.1 1.6 6.9 0 12.5-5.6 12.5-12.5S30.9 11.5 24 11.5Z"
              stroke="#FFFFFF"
              strokeWidth="2.6"
              strokeLinejoin="round"
            />
            <path
              d="M19.5 18.8c.3-.6.8-.6 1.2-.6h1c.3 0 .6.2.8.6l1 2.4c.1.3.1.7-.2 1l-.7.8c-.2.2-.3.5-.1.8.6 1.1 1.8 2.3 3 3 .3.2.6.1.8-.1l.8-.8c.3-.3.7-.3 1-.2l2.3 1.1c.4.2.6.5.5.9l-.3 1.1c-.2.6-.7 1-1.3 1.2-1.8.4-4.2-.2-6.8-2.4-2.5-2.1-3.8-4.4-4-6.4-.1-.8.3-1.7 1-2.4Z"
              fill="#FFFFFF"
            />
          </svg>
        </span>
      );
    case "telegram":
      return (
        <span className={wrapper} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#26A5E4" />
            <path
              d="M35.5 14.2 12.3 23.1c-.9.3-.9 1.6 0 1.9l5.7 1.9 2.2 6.8c.3.8 1.3 1 1.9.4l3.2-3.2 6.1 4.5c.8.6 1.9.1 2.1-.8l3.7-18.8c.2-1-.8-1.9-1.7-1.6Z"
              fill="#FFFFFF"
            />
            <path d="M20.2 26.9 32.1 18l-8.9 10.6-.8 4.4-2.2-6.1Z" fill="#BAE6FD" />
          </svg>
        </span>
      );
    case "google":
      return (
        <span className={wrapper} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#FFFFFF" />
            <rect
              x="0.75"
              y="0.75"
              width="46.5"
              height="46.5"
              rx="11.25"
              stroke="#E2E8F0"
              strokeWidth="1.5"
            />
            <path
              d="M33.6 24.2c0-.66-.06-1.29-.17-1.9H24v3.6h5.38a4.6 4.6 0 0 1-2 3.02v2.5h3.24c1.9-1.74 2.98-4.3 2.98-7.22Z"
              fill="#4285F4"
            />
            <path
              d="M24 34c2.72 0 5.01-.9 6.68-2.44l-3.24-2.5c-.9.6-2.04.96-3.44.96-2.64 0-4.88-1.78-5.68-4.18h-3.34v2.58A10 10 0 0 0 24 34Z"
              fill="#34A853"
            />
            <path
              d="M18.32 25.84a6 6 0 0 1 0-3.82v-2.58h-3.34a10 10 0 0 0 0 8.98l3.34-2.58Z"
              fill="#FBBC04"
            />
            <path
              d="M24 17.98c1.48 0 2.81.51 3.86 1.5l2.88-2.88C29.01 15.09 26.72 14 24 14a10 10 0 0 0-9.02 5.44l3.34 2.58c.8-2.4 3.04-4.04 5.68-4.04Z"
              fill="#EA4335"
            />
          </svg>
        </span>
      );
    case "chatgpt":
      return (
        <span className={wrapper} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#10A37F" />
            <path
              d="M24 12.5c2.2 0 4.2 1.1 5.3 3 2.1.2 3.9 1.4 4.8 3.3 1 2 .8 4.4-.5 6.1.3 2.1-.4 4.2-2 5.6-1.6 1.4-3.8 1.9-5.9 1.2-1.6 1.4-3.8 2-5.9 1.4-2.1-.5-3.8-2.1-4.4-4.2-2-.8-3.4-2.6-3.7-4.8-.3-2.1.6-4.2 2.2-5.5.1-2.2 1.3-4.1 3.2-5.1 1.9-1 4.2-1 6.1.1.3-.1.5-.1.8-.1Z"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <circle cx="24" cy="24" r="3.5" fill="#FFFFFF" />
          </svg>
        </span>
      );
    default:
      return (
        <span
          className={`${wrapper} bg-[#2563EB] text-sm font-extrabold text-white`}
          style={style}
          aria-hidden="true"
          title={name}
        >
          {name
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0])
            .join("")
            .toUpperCase()}
        </span>
      );
  }
}

/** Landing skeleton shown while the request-time catalog streams in. */
export function OtpServicesSkeleton() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-8 h-32 animate-pulse rounded-2xl bg-[#DBEAFE] motion-reduce:animate-none" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-56 animate-pulse rounded-2xl border border-[#BFDBFE] bg-white motion-reduce:animate-none"
          />
        ))}
      </div>
    </div>
  );
}