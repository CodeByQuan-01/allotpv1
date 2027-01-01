"use client";

import { ArrowCounterClockwise, ChartLineUp } from "@phosphor-icons/react";
import { formatKobo } from "@/lib/format";
import {
  formatDateTime,
  formatQuantity,
  isPositiveKobo,
  reasonCodeLabel,
  shortId,
} from "@/lib/order-labels";
import type { SmmOrder } from "@/lib/orders-client";
import { smmMetricLabel } from "@/lib/smm-validation";
import {
  FeedNotice,
  OrdersEmptyState,
  OrdersErrorState,
  OrdersLoadingState,
} from "./feed-states";
import { smmStatusMeta } from "./order-status";
import { StatusBadge } from "./status-badge";
import type { OrdersFeed } from "./use-orders-feed";

/**
 * Indeterminate fallback for legacy rows created before the API exposed
 * `delivered`/`remains` — no fake percentage is shown for those.
 */
function IndeterminateProgress() {
  return (
    <div
      role="progressbar"
      aria-label="Order in progress"
      className="h-1.5 w-full overflow-hidden rounded-full bg-[#2563EB]/10"
    >
      <div className="h-full w-2/5 rounded-full bg-[#2563EB] motion-safe:animate-pulse" />
    </div>
  );
}

/**
 * Determinate "Still Dropping" bar: units delivered so far over the ordered
 * quantity. The caller clamps delivered into [0, quantity], so the percent
 * (BigInt math — never floats) is always 0–100 and safe for ARIA values.
 */
function DeterminateProgress({
  delivered,
  quantity,
}: {
  delivered: bigint;
  quantity: bigint;
}) {
  const percent = Number((delivered * 100n) / quantity);
  return (
    <div
      role="progressbar"
      aria-label="Delivery progress"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-1.5 w-full overflow-hidden rounded-full bg-[#2563EB]/10"
    >
      <div
        className="h-full rounded-full bg-[#2563EB]"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

/**
 * BigInt delivery progress for an order, or null when the row predates the
 * progress fields (legacy rows keep the indeterminate bar). Delivered is
 * defensively clamped into [0, quantity]; unparsable values degrade to null.
 */
function deliveryProgress(
  order: SmmOrder,
): { delivered: bigint; quantity: bigint } | null {
  if (order.delivered == null || order.remains == null) return null;
  try {
    const quantity = BigInt(order.quantity.trim());
    if (quantity <= 0n) return null;
    let delivered = BigInt(order.delivered.trim());
    if (delivered < 0n) delivered = 0n;
    if (delivered > quantity) delivered = quantity;
    return { delivered, quantity };
  } catch {
    return null;
  }
}

/** Refund details for an SMM order, or null when nothing was refunded. */
function refundSummary(
  order: SmmOrder,
): { amountKobo: string; note: string } | null {
  if (order.status === "partial") {
    if (!order.refundedKobo || !isPositiveKobo(order.refundedKobo)) return null;
    return { amountKobo: order.refundedKobo, note: "Partial refund" };
  }
  if (order.status === "canceled") {
    const refunded =
      order.refundedKobo && isPositiveKobo(order.refundedKobo)
        ? order.refundedKobo
        : null;
    return { amountKobo: refunded ?? order.chargedKobo, note: "Full refund" };
  }
  if (order.refundedKobo && isPositiveKobo(order.refundedKobo)) {
    return { amountKobo: order.refundedKobo, note: "Refund" };
  }
  return null;
}

function SmmOrderCard({ order }: { order: SmmOrder }) {
  const meta = smmStatusMeta(order.status);
  const reason = reasonCodeLabel(order.reasonCode);
  const refund = refundSummary(order);
  const progress = deliveryProgress(order);
  const metricLabel = smmMetricLabel(order.metric);
  // The catalog name is customer-safe; skip it when it just repeats the
  // metric label (seeded rows use the identical name).
  const showServiceName =
    order.serviceName != null &&
    order.serviceName.trim().toLowerCase() !== metricLabel.toLowerCase();
  const partialRefundPending =
    order.status === "partial" &&
    (!order.refundedKobo || !isPositiveKobo(order.refundedKobo));

  return (
    <li className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h3 className="text-sm font-semibold text-foreground">
              {metricLabel}
            </h3>
            {showServiceName ? (
              <span className="text-xs text-muted-foreground">
                {order.serviceName}
              </span>
            ) : null}
            <span className="text-xs text-muted-foreground">
              Quantity{" "}
              <span className="font-mono font-medium tabular-nums text-foreground">
                {formatQuantity(order.quantity)}
              </span>
            </span>
          </div>
          <p
            className="truncate font-mono text-xs text-muted-foreground"
            title={order.link}
          >
            {order.link}
          </p>
        </div>
        <StatusBadge meta={meta} />
      </div>

      {meta.inProgress ? (
        <div className="mt-3 space-y-1.5">
          {progress ? (
            <>
              <p className="text-xs text-muted-foreground">
                <span className="font-mono font-medium tabular-nums text-foreground">
                  {formatQuantity(progress.delivered)}
                </span>{" "}
                /{" "}
                <span className="font-mono tabular-nums text-foreground">
                  {formatQuantity(progress.quantity)}
                </span>{" "}
                delivered
              </p>
              <DeterminateProgress
                delivered={progress.delivered}
                quantity={progress.quantity}
              />
            </>
          ) : (
            <IndeterminateProgress />
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            Your order is on its way. Delivery can take a little while — no
            action is needed.
          </p>
        </div>
      ) : null}

      {refund || partialRefundPending || reason ? (
        <div className="mt-3 space-y-1.5">
          {refund ? (
            <p className="inline-flex flex-wrap items-center gap-1.5 text-xs font-medium text-emerald-700">
              <ArrowCounterClockwise size={14} weight="bold" aria-hidden="true" />
              Refunded to wallet:{" "}
              <span className="font-mono tabular-nums">
                {formatKobo(refund.amountKobo)}
              </span>
              <span className="font-normal text-emerald-700/80">
                ({refund.note})
              </span>
            </p>
          ) : partialRefundPending ? (
            <p className="text-xs font-medium text-amber-700">
              Partial refund is being calculated — this order updates
              automatically.
            </p>
          ) : null}
          {reason ? (
            <p className="text-xs text-muted-foreground">{reason}</p>
          ) : null}
        </div>
      ) : null}

      <dl className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-border pt-3 text-xs">
        <div className="flex items-baseline gap-1.5">
          <dt className="text-muted-foreground">Amount</dt>
          <dd className="font-mono font-medium tabular-nums text-foreground">
            {formatKobo(order.chargedKobo)}
          </dd>
        </div>
        <div className="flex items-baseline gap-1.5">
          <dt className="text-muted-foreground">Ordered</dt>
          <dd className="tabular-nums text-muted-foreground">
            {formatDateTime(order.createdAt)}
          </dd>
        </div>
        <div className="flex items-baseline gap-1.5">
          <dt className="text-muted-foreground">Ref</dt>
          <dd
            className="font-mono tabular-nums text-muted-foreground"
            title={order.id}
          >
            {shortId(order.id)}
            <span className="sr-only"> — full reference {order.id}</span>
          </dd>
        </div>
      </dl>
    </li>
  );
}

/** SMM order history: well-structured cards with link, quantity and refunds. */
export function SmmOrdersPanel({ feed }: { feed: OrdersFeed<SmmOrder> }) {
  if (feed.loading) {
    return <OrdersLoadingState label="Loading your social growth orders…" />;
  }

  if (feed.error) {
    return <OrdersErrorState message={feed.error} onRetry={feed.retry} />;
  }

  if (feed.orders.length === 0) {
    return (
      <OrdersEmptyState
        icon={ChartLineUp}
        title="No social growth orders yet"
        description="Grow your followers, likes or subscribers and your delivery status, progress and refunds will show up here."
        ctaHref="/smm"
        ctaLabel="Explore social growth"
      />
    );
  }

  return (
    <div className="space-y-3">
      <FeedNotice inProgress={feed.inProgress} stale={feed.stale} />
      <ul className="space-y-3">
        {feed.orders.map((order) => (
          <SmmOrderCard key={order.id} order={order} />
        ))}
      </ul>
    </div>
  );
}
