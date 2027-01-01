import Link from "next/link";
import {
  ArrowClockwiseIcon,
  ArrowRightIcon,
  InstagramLogoIcon,
  TiktokLogoIcon,
  TrendUpIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { SmmCatalogItem } from "@/lib/catalog-types";
import { formatKobo } from "@/lib/format";
import {
  platformPatternForMetric,
  smmMetricLabel,
} from "@/lib/smm-validation";

const COUNT_FORMAT = new Intl.NumberFormat("en-NG");

function formatCount(value: number): string {
  return COUNT_FORMAT.format(value);
}

function PlatformMark({ metric }: { metric: string }) {
  if (metric.startsWith("instagram")) {
    return <InstagramLogoIcon size={20} weight="duotone" aria-hidden="true" />;
  }
  if (metric.startsWith("tiktok")) {
    return <TiktokLogoIcon size={20} weight="duotone" aria-hidden="true" />;
  }
  return <TrendUpIcon size={20} weight="duotone" aria-hidden="true" />;
}

/**
 * Customer-facing SMM service card. Shows only anonymized catalog fields:
 * service name, platform hint, quantity range, refill/cancel availability,
 * and the naira price at the minimum quantity. Never shows provider names,
 * upstream rates, or USD amounts.
 */
export function SmmServiceCard({ item }: { item: SmmCatalogItem }) {
  const pattern = platformPatternForMetric(item.metric);
  const platformLabel = pattern?.platform ?? smmMetricLabel(item.metric);
  const priceKobo =
    item.orderable && item.priceAtMinKobo !== null ? item.priceAtMinKobo : null;
  const available = priceKobo !== null;

  return (
    <article className="flex h-full w-full flex-col rounded-xl border border-border bg-card p-5 transition-colors hover:border-slate-300">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#2563EB]"
            aria-hidden="true"
          >
            <PlatformMark metric={item.metric} />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {platformLabel}
            </p>
            <h3 className="truncate text-sm font-semibold leading-tight text-foreground">
              {item.serviceName}
            </h3>
          </div>
        </div>
        {!available && (
          <span className="inline-flex shrink-0 items-center rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            Unavailable
          </span>
        )}
      </div>

      <p className="mt-4 font-mono text-xs tabular-nums text-muted-foreground">
        Min {formatCount(item.minQuantity)} · Max {formatCount(item.maxQuantity)} units
      </p>

      {(item.refill || item.cancel) && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {item.refill && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
              <ArrowClockwiseIcon size={11} weight="bold" aria-hidden="true" />
              Refill enabled
            </span>
          )}
          {item.cancel && (
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-slate-400"
              />
              Cancellation available
            </span>
          )}
        </div>
      )}

      <div className="mt-auto pt-5">
        <div className="flex items-end justify-between gap-3 border-t border-border pt-4">
          <div className="min-w-0">
            {available ? (
              <>
                <p className="text-[11px] text-muted-foreground">From</p>
                <p className="font-mono text-lg font-semibold leading-tight tabular-nums text-foreground">
                  {formatKobo(priceKobo)}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  for {formatCount(item.minQuantity)} units
                </p>
              </>
            ) : (
              <p className="text-xs leading-relaxed text-muted-foreground">
                Not available for ordering right now
              </p>
            )}
          </div>
          {available && (
            <Link
              href={`/smm/order?service=${encodeURIComponent(item.id)}`}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] px-4 text-sm font-medium text-white transition-colors hover:bg-[#1d4ed8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
            >
              Order
              <ArrowRightIcon size={14} weight="bold" aria-hidden="true" />
              <span className="sr-only"> {item.serviceName}</span>
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}
