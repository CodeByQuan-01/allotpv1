import { Suspense } from "react";
import type { Metadata } from "next";
import {
  ChatCircleDotsIcon,
  DeviceMobileIcon,
  LightningIcon,
  ShieldCheckIcon,
} from "@phosphor-icons/react/dist/ssr";
import { StorefrontShell } from "@/components/storefront/shell";
import { getOtpCatalog } from "@/lib/catalog-otp";
import type { OtpCatalogItem } from "@/lib/catalog-types";
import { CatalogSkeleton } from "@/components/catalog/catalog-skeleton";
import {
  CatalogLoadError,
  OtpCatalog,
} from "@/components/catalog/otp-catalog";

export const metadata: Metadata = {
  title: "OTP verification numbers — AllOTP",
  description:
    "Buy temporary numbers for SMS verification with your naira wallet. Auto-refund if no SMS arrives — no card needed.",
};

const TRUST_POINTS = [
  {
    icon: ShieldCheckIcon,
    title: "Auto-refund if no SMS",
    body: "If a code doesn't arrive, the held amount returns to your wallet automatically.",
  },
  {
    icon: LightningIcon,
    title: "Instant wallet hold",
    body: "Pay from your naira balance — no card needed.",
  },
  {
    icon: ChatCircleDotsIcon,
    title: "Codes in one place",
    body: "The OTP appears in Orders the moment the SMS arrives.",
  },
] as const;

export default function ServicesPage() {
  return (
    <StorefrontShell active="services">
      <div className="space-y-8">
        <header className="max-w-2xl space-y-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-1 text-xs font-medium text-[#1D4ED8]">
            <DeviceMobileIcon size={14} weight="duotone" aria-hidden="true" />
            OTP verification numbers
          </span>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground md:text-4xl">
            Verify any app with a temporary number
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground md:text-base">
            Temporary numbers for SMS verification — pay from your naira wallet,
            auto-refund if no SMS arrives.
          </p>
        </header>

        <ul className="grid gap-3 sm:grid-cols-3" aria-label="Why buy from AllOTP">
          {TRUST_POINTS.map(({ icon: Icon, title, body }) => (
            <li
              key={title}
              className="flex items-start gap-3 rounded-xl border border-border bg-card p-4"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#2563EB]">
                <Icon size={18} weight="duotone" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {body}
                </p>
              </div>
            </li>
          ))}
        </ul>

        {/* Cache Components: getOtpCatalog() calls connection(), so the catalog
            streams at request time while the shell above prerenders. */}
        <Suspense fallback={<CatalogSkeleton />}>
          <OtpCatalogSection />
        </Suspense>
      </div>
    </StorefrontShell>
  );
}

async function OtpCatalogSection() {
  let items: OtpCatalogItem[];
  try {
    items = await getOtpCatalog();
  } catch {
    return <CatalogLoadError />;
  }
  return <OtpCatalog items={items} />;
}
