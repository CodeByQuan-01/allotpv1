import { cn } from "@/lib/utils";

/**
 * Static loading skeletons for the OTP catalog pages. Rendered as the
 * <Suspense> fallback while the request-time catalog streams in (Cache
 * Components: the page shell prerenders, the catalog resolves per request).
 */

function SkeletonBar({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-md bg-muted motion-reduce:animate-none",
        className,
      )}
    />
  );
}

export function CatalogSkeleton() {
  return (
    <div role="status" aria-live="polite" className="space-y-4">
      <span className="sr-only">Loading services…</span>
      <div
        className="flex items-baseline justify-between gap-2"
        aria-hidden="true"
      >
        <SkeletonBar className="h-6 w-40" />
        <SkeletonBar className="h-4 w-20" />
      </div>
      <ul
        aria-hidden="true"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        {Array.from({ length: 6 }, (_, index) => (
          <li
            key={index}
            className="flex h-full flex-col rounded-xl border border-border bg-card p-5"
          >
            <div className="flex items-start gap-3">
              <SkeletonBar className="size-10 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1 space-y-2">
                <SkeletonBar className="h-5 w-3/4" />
                <SkeletonBar className="h-3.5 w-1/2" />
              </div>
            </div>
            <div className="mt-5">
              <SkeletonBar className="h-6 w-28" />
            </div>
            <div className="mt-auto pt-5">
              <SkeletonBar className="h-10 w-full rounded-lg" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ServiceDetailSkeleton() {
  return (
    <div role="status" aria-live="polite" className="space-y-6">
      <span className="sr-only">Loading service details…</span>
      <div
        aria-hidden="true"
        className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start"
      >
        <div className="space-y-6">
          <div className="rounded-xl border border-border bg-card p-5 md:p-6">
            <div className="flex items-start gap-4">
              <SkeletonBar className="size-12 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1 space-y-2">
                <SkeletonBar className="h-8 w-48 max-w-full" />
                <SkeletonBar className="h-4 w-28" />
              </div>
            </div>
            <div className="mt-6 border-t border-border pt-5">
              <SkeletonBar className="h-3.5 w-28" />
              <SkeletonBar className="mt-2 h-8 w-36" />
              <SkeletonBar className="mt-3 h-3.5 w-2/3" />
            </div>
          </div>
          <div className="rounded-xl border border-border bg-card p-5 md:p-6">
            <SkeletonBar className="h-5 w-32" />
            <div className="mt-5 space-y-4">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="flex items-start gap-3">
                  <SkeletonBar className="size-8 shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <SkeletonBar className="h-4 w-2/3" />
                    <SkeletonBar className="h-3.5 w-full" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 md:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2">
              <SkeletonBar className="h-5 w-32" />
              <SkeletonBar className="h-3.5 w-44 max-w-full" />
            </div>
            <SkeletonBar className="size-10 shrink-0 rounded-lg" />
          </div>
          <div className="mt-5 space-y-2.5 rounded-xl border border-border bg-muted/40 p-4">
            <SkeletonBar className="h-4 w-full" />
            <SkeletonBar className="h-4 w-4/5" />
          </div>
          <SkeletonBar className="mt-5 h-11 w-full rounded-lg" />
          <SkeletonBar className="mx-auto mt-3 h-3.5 w-3/4" />
        </div>
      </div>
    </div>
  );
}
