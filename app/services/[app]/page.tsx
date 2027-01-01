import { Suspense } from "react";
import type { Metadata } from "next";
import { StorefrontShell } from "@/components/storefront/shell";
import { getOtpService } from "@/lib/catalog-otp";
import type { OtpCatalogItem } from "@/lib/catalog-types";
import { ServiceDetailSkeleton } from "@/components/catalog/catalog-skeleton";
import {
  ServiceDetail,
  ServiceLoadError,
  ServiceNotFound,
} from "@/components/catalog/service-detail";

export const metadata: Metadata = {
  title: "Buy a verification number — AllOTP",
  description:
    "Buy a temporary number for SMS verification with your naira wallet. Auto-refund if no SMS arrives.",
};

/** Decode the route slug, tolerating malformed percent-encoding. */
function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export default function ServiceDetailPage({
  params,
}: {
  params: Promise<{ app: string }>;
}) {
  // Cache Components: params is request-time and getOtpService() calls
  // connection(), so both live inside Suspense while the shell prerenders.
  return (
    <StorefrontShell
      active="services"
      backHref="/services"
      backLabel="All services"
    >
      <Suspense fallback={<ServiceDetailSkeleton />}>
        <ServiceDetailContent params={params} />
      </Suspense>
    </StorefrontShell>
  );
}

async function ServiceDetailContent({
  params,
}: {
  params: Promise<{ app: string }>;
}) {
  const { app } = await params;
  const serviceKey = safeDecode(app);

  let item: OtpCatalogItem | null;
  try {
    item = await getOtpService(serviceKey);
  } catch {
    return <ServiceLoadError />;
  }

  if (!item) {
    // Inline not-found state: the catalog loads inside a streamed Suspense
    // boundary, so throwing notFound() here could not set a real 404 status.
    return <ServiceNotFound />;
  }

  return <ServiceDetail item={item} />;
}
