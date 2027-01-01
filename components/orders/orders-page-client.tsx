"use client";

import { PageLoading } from "@/components/dashboard/app-shell";
import { useSessionGuard } from "@/components/dashboard/use-session-guard";
import { StorefrontShell } from "@/components/storefront/shell";
import { OrdersView, type OrdersTab } from "./orders-view";

/**
 * Client entry for /orders: resolves the session (redirects signed-out
 * visitors to /sign-in?callbackURL=/orders) and only then mounts the order
 * feeds, so no order request fires before auth is confirmed.
 */
export function OrdersPageClient({ initialTab }: { initialTab: OrdersTab }) {
  const { loading } = useSessionGuard("/orders");

  if (loading) return <PageLoading />;

  return (
    <StorefrontShell active="orders">
      <OrdersView initialTab={initialTab} />
    </StorefrontShell>
  );
}
