"use client";

import { ArrowCounterClockwise, ChatsCircle } from "@phosphor-icons/react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatKobo } from "@/lib/format";
import {
  formatDateTime,
  reasonCodeLabel,
  shortId,
} from "@/lib/order-labels";
import type { OtpOrder } from "@/lib/orders-client";
import { CopyCodeButton } from "./copy-button";
import { CountdownTo, ElapsedSince } from "./elapsed-time";
import {
  FeedNotice,
  OrdersEmptyState,
  OrdersErrorState,
  OrdersLoadingState,
} from "./feed-states";
import { otpStatusMeta } from "./order-status";
import { StatusBadge } from "./status-badge";
import type { OrdersFeed } from "./use-orders-feed";

/** Closed statuses where the held amount was returned to the wallet. */
const REFUND_STATUSES = new Set(["released", "refunded", "expired", "cancelled"]);

function RefId({ id }: { id: string }) {
  return (
    <span
      className="font-mono text-xs whitespace-nowrap tabular-nums text-muted-foreground"
      title={id}
    >
      <span className="sr-only">Reference </span>
      {shortId(id)}
      <span className="sr-only"> — full reference {id}</span>
    </span>
  );
}

/**
 * Status-specific body for an OTP order: live wait timer, delivered code +
 * copy button, refund details, or a calm neutral note while confirming.
 * Never shows provider names, upstream costs, or raw error text.
 */
function OtpOrderDetails({ order }: { order: OtpOrder }) {
  const { status } = order;
  const reason = reasonCodeLabel(order.reasonCode);

  if (status === "pending") {
    return (
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">
          <CountdownTo
            iso={order.expiresAt}
            prefix="Auto-refund in"
            expiredLabel="Auto-refund is being processed…"
            fallback={<ElapsedSince iso={order.createdAt} />}
          />
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {order.expiresAt
            ? "Waiting for SMS — the countdown is an estimate. If the code does not arrive in time, your hold is refunded automatically."
            : "Your code will appear here as soon as the SMS arrives."}
        </p>
      </div>
    );
  }

  if (status === "canceling") {
    return (
      <p className="text-xs leading-relaxed text-muted-foreground">
        Cancelling this order and releasing your hold — this only takes a
        moment.
      </p>
    );
  }

  if (status === "needs_reconcile") {
    return (
      <p className="text-xs leading-relaxed text-muted-foreground">
        We&apos;re confirming this order. No action is needed — its status
        updates automatically.
      </p>
    );
  }

  if (status === "received" || status === "captured") {
    const code = order.otpCode;
    return (
      <div className="space-y-2">
        {code ? (
          <div className="inline-flex max-w-full flex-col gap-1.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF]/70 px-3 py-2.5">
            <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              OTP code
            </span>
            <span className="font-mono text-2xl leading-none font-semibold tracking-wider break-all tabular-nums text-[#0F172A] select-all">
              {code}
            </span>
            <div className="pt-0.5">
              <CopyCodeButton value={code} orderRef={shortId(order.id)} />
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {status === "captured"
              ? "Code delivered — it is no longer stored on this order."
              : "Code delivered."}
          </p>
        )}
        {order.phoneNumber ? (
          <p className="text-xs text-muted-foreground">
            Number{" "}
            <span className="font-mono font-medium tabular-nums text-foreground select-all">
              {order.phoneNumber}
            </span>
          </p>
        ) : null}
      </div>
    );
  }

  if (REFUND_STATUSES.has(status)) {
    return (
      <div className="space-y-1.5">
        {reason ? <p className="text-sm text-foreground">{reason}</p> : null}
        <p className="inline-flex flex-wrap items-center gap-1.5 text-xs font-medium text-emerald-700">
          <ArrowCounterClockwise size={14} weight="bold" aria-hidden="true" />
          Refunded to wallet:{" "}
          <span className="font-mono tabular-nums">
            {formatKobo(order.chargedKobo)}
          </span>
        </p>
      </div>
    );
  }

  // Unknown / future status: stay graceful, never show raw codes or errors.
  return (
    <div className="space-y-1.5">
      {reason ? <p className="text-sm text-foreground">{reason}</p> : null}
      <p className="text-xs leading-relaxed text-muted-foreground">
        We&apos;ll show more details here as soon as this order updates.
      </p>
    </div>
  );
}

function OtpAmount({ order }: { order: OtpOrder }) {
  return (
    <span className="font-mono font-medium tabular-nums text-foreground">
      {formatKobo(order.chargedKobo)}
    </span>
  );
}

/** OTP order history: stacked cards on mobile, semantic table on desktop. */
export function OtpOrdersPanel({ feed }: { feed: OrdersFeed<OtpOrder> }) {
  if (feed.loading) {
    return <OrdersLoadingState label="Loading your OTP orders…" />;
  }

  if (feed.error) {
    return <OrdersErrorState message={feed.error} onRetry={feed.retry} />;
  }

  if (feed.orders.length === 0) {
    return (
      <OrdersEmptyState
        icon={ChatsCircle}
        title="No OTP orders yet"
        description="Buy a temporary number for your favourite app and your codes, statuses and refunds will appear here."
        ctaHref="/services"
        ctaLabel="Browse OTP services"
      />
    );
  }

  return (
    <div className="space-y-3">
      <FeedNotice inProgress={feed.inProgress} stale={feed.stale} />

      {/* Mobile: stacked cards (a table is too cramped on small screens). */}
      <ul className="space-y-3 md:hidden">
        {feed.orders.map((order) => (
          <li
            key={order.id}
            className="rounded-xl border border-border bg-card p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <RefId id={order.id} />
              <StatusBadge meta={otpStatusMeta(order.status)} />
            </div>
            <div className="mt-3">
              <OtpOrderDetails order={order} />
            </div>
            <dl className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-border pt-3 text-xs">
              <div className="flex items-baseline gap-1.5">
                <dt className="text-muted-foreground">Amount</dt>
                <dd>
                  <OtpAmount order={order} />
                </dd>
              </div>
              <div className="flex items-baseline gap-1.5">
                <dt className="text-muted-foreground">Ordered</dt>
                <dd className="tabular-nums text-muted-foreground">
                  {formatDateTime(order.createdAt)}
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>

      {/* Desktop: semantic table. */}
      <div className="hidden overflow-hidden rounded-xl border border-border bg-card md:block">
        <Table aria-label="OTP order history" className="text-sm">
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead
                scope="col"
                className="h-10 px-4 text-xs font-medium text-muted-foreground"
              >
                Order
              </TableHead>
              <TableHead
                scope="col"
                className="h-10 px-4 text-xs font-medium text-muted-foreground"
              >
                Status
              </TableHead>
              <TableHead
                scope="col"
                className="h-10 px-4 text-xs font-medium text-muted-foreground"
              >
                Details
              </TableHead>
              <TableHead
                scope="col"
                className="h-10 px-4 text-xs font-medium text-muted-foreground"
              >
                Amount
              </TableHead>
              <TableHead
                scope="col"
                className="h-10 px-4 text-xs font-medium text-muted-foreground"
              >
                Ordered
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {feed.orders.map((order) => (
              <TableRow key={order.id} className="border-border">
                <TableCell className="px-4 py-3.5 align-top whitespace-nowrap">
                  <RefId id={order.id} />
                </TableCell>
                <TableCell className="px-4 py-3.5 align-top">
                  <StatusBadge meta={otpStatusMeta(order.status)} />
                </TableCell>
                <TableCell className="px-4 py-3.5 align-top whitespace-normal">
                  <OtpOrderDetails order={order} />
                </TableCell>
                <TableCell className="px-4 py-3.5 align-top whitespace-nowrap">
                  <OtpAmount order={order} />
                </TableCell>
                <TableCell className="px-4 py-3.5 align-top text-xs whitespace-nowrap tabular-nums text-muted-foreground">
                  {formatDateTime(order.createdAt)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
