"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { shortId } from "@/lib/order-labels";
import type { OtpOrder, SmmOrder } from "@/lib/orders-client";
import { otpStatusLabel, smmStatusLabel } from "./order-status";
import { OtpOrdersPanel } from "./otp-orders-panel";
import { SmmOrdersPanel } from "./smm-orders-panel";
import { useOrdersFeed } from "./use-orders-feed";

export type OrdersTab = "otp" | "smm";

const TAB_TRIGGER_CLASS = [
  "h-9 flex-none gap-2 rounded-lg px-3 py-1 text-sm font-medium text-muted-foreground transition-colors sm:px-4",
  "hover:text-foreground",
  "data-active:bg-[#2563EB] data-active:text-white data-active:hover:bg-[#1d4ed8] data-active:hover:text-white",
  "focus-visible:border-[#2563EB] focus-visible:ring-[#2563EB]/30 focus-visible:outline-[#2563EB]",
].join(" ");

function TabCount({
  count,
  ready,
  active,
}: {
  count: number;
  ready: boolean;
  active: boolean;
}) {
  if (!ready) return null;
  return (
    <>
      <span
        aria-hidden="true"
        className={
          active
            ? "rounded-full bg-white/20 px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-white"
            : "rounded-full bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-muted-foreground"
        }
      >
        {count}
      </span>
      <span className="sr-only">{count} orders</span>
    </>
  );
}

function diffStatuses<T extends { id: string; status: string }>(
  previous: Map<string, string> | null,
  orders: T[],
  describe: (order: T) => string,
): string[] {
  if (!previous) return [];
  const changes: string[] = [];
  for (const order of orders) {
    const before = previous.get(order.id);
    if (before !== undefined && before !== order.status) {
      changes.push(describe(order));
    }
  }
  return changes;
}

/**
 * The signed-in Orders screen: OTP numbers and social growth tabs, each with
 * its own loading / error / empty states and live polling while the active
 * tab has orders in progress. Status changes are announced politely.
 */
export function OrdersView({ initialTab }: { initialTab: OrdersTab }) {
  const router = useRouter();
  const [tab, setTab] = useState<OrdersTab>(initialTab);
  const [liveMessage, setLiveMessage] = useState("");

  const handleUnauthorized = useCallback(() => {
    router.replace(`/sign-in?callbackURL=${encodeURIComponent("/orders")}`);
  }, [router]);

  const otp = useOrdersFeed<OtpOrder>({
    kind: "otp",
    active: tab === "otp",
    onUnauthorized: handleUnauthorized,
  });
  const smm = useOrdersFeed<SmmOrder>({
    kind: "smm",
    active: tab === "smm",
    onUnauthorized: handleUnauthorized,
  });

  // Announce status transitions from background refreshes (never the first load).
  const otpSeenRef = useRef<Map<string, string> | null>(null);
  const smmSeenRef = useRef<Map<string, string> | null>(null);

  useEffect(() => {
    if (!otp.loaded) return;
    const previous = otpSeenRef.current;
    otpSeenRef.current = new Map(otp.orders.map((o) => [o.id, o.status]));
    const changes = diffStatuses(
      previous,
      otp.orders,
      (o) => `OTP order ${shortId(o.id)} is now ${otpStatusLabel(o.status)}.`,
    );
    if (changes.length > 0) setLiveMessage(`Order updated: ${changes.join(" ")}`);
  }, [otp.loaded, otp.orders]);

  useEffect(() => {
    if (!smm.loaded) return;
    const previous = smmSeenRef.current;
    smmSeenRef.current = new Map(smm.orders.map((o) => [o.id, o.status]));
    const changes = diffStatuses(
      previous,
      smm.orders,
      (o) =>
        `Social growth order ${shortId(o.id)} is now ${smmStatusLabel(o.status)}.`,
    );
    if (changes.length > 0) setLiveMessage(`Order updated: ${changes.join(" ")}`);
  }, [smm.loaded, smm.orders]);

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Orders</h1>
        <p className="text-sm text-muted-foreground">
          Track your OTP number orders and social growth orders in one place.
        </p>
      </header>

      {/* Polite live region for background status updates. */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {liveMessage}
      </div>

      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (value === "otp" || value === "smm") setTab(value);
        }}
        className="gap-4"
      >
        <TabsList
          aria-label="Order history"
          variant="default"
          className="flex h-auto w-full justify-start gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1 group-data-horizontal/tabs:h-auto sm:w-fit"
        >
          <TabsTrigger value="otp" className={TAB_TRIGGER_CLASS}>
            OTP numbers
            <TabCount
              count={otp.orders.length}
              ready={otp.loaded}
              active={tab === "otp"}
            />
          </TabsTrigger>
          <TabsTrigger value="smm" className={TAB_TRIGGER_CLASS}>
            Social growth
            <TabCount
              count={smm.orders.length}
              ready={smm.loaded}
              active={tab === "smm"}
            />
          </TabsTrigger>
        </TabsList>

        <TabsContent value="otp" className="pt-1">
          <OtpOrdersPanel feed={otp} />
        </TabsContent>
        <TabsContent value="smm" className="pt-1">
          <SmmOrdersPanel feed={smm} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
