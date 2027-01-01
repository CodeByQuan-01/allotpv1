import { Suspense } from "react";
import type { Metadata } from "next";
import { PageLoading } from "@/components/dashboard/app-shell";
import { OrdersPageClient } from "@/components/orders/orders-page-client";

export const metadata: Metadata = {
  title: "Orders — AllOTP",
  description:
    "Track your OTP number orders and social growth orders in one place.",
};

function parseTab(value: string | string[] | undefined): "otp" | "smm" {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "smm" ? "smm" : "otp";
}

export default function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Cache Components: ?tab= is a request-time value, so the subtree that
  // reads it sits behind a Suspense boundary (the shell stays prerenderable).
  return (
    <Suspense
      fallback={
        <PageLoading
          title="Loading your orders…"
          subtitle="Checking your session and fetching your order history."
        />
      }
    >
      <OrdersPageContent searchParams={searchParams} />
    </Suspense>
  );
}

async function OrdersPageContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  return <OrdersPageClient initialTab={parseTab(params.tab)} />;
}
