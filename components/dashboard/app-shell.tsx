import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";

/**
 * Lightweight chrome for the signed-in app pages (dashboard, wallet,
 * deposit, history): logo header + centered content column. No nav menu —
 * these pages are destinations, not the marketing site.
 */
export function AppShell({
  children,
  backHref,
  backLabel,
  maxWidthClass = "max-w-3xl",
}: {
  children: ReactNode;
  /** Optional "back" link shown top-right (e.g. back to the dashboard). */
  backHref?: string;
  backLabel?: string;
  maxWidthClass?: string;
}) {
  return (
    <div className="flex min-h-svh flex-col bg-muted/40 font-sans">
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2" aria-label="AllOTP home">
            <svg
              viewBox="0 0 64 64"
              fill="currentColor"
              className="shrink-0 size-8"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M14.76 35.04 L24.95 12.2 L30.96 30.71 L29.02 35.04Z M11.47 42.4 L14.06 36.6 L28.32 36.6 L25.73 42.4Z M6.24 54.08 L10.77 43.96 L25.03 43.96 L20.5 54.08Z M26 9.92 L38 9.92 L57.76 54.08 L43.5 54.08 L38.27 42.4 L27.53 42.4 L30.12 36.6 L35.68 36.6 L32 28.38Z" />
            </svg>
            <span className="font-sans font-bold text-lg tracking-tight">AllOTP</span>
          </Link>
          {backHref && (
            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeftIcon size={14} weight="bold" />
              {backLabel ?? "Back"}
            </Link>
          )}
        </div>
      </header>
      <main className={cn("mx-auto w-full flex-1 px-4 py-8 md:py-10", maxWidthClass)}>
        {children}
      </main>
    </div>
  );
}

/** Full-screen loading state shown while the session guard resolves. */
export function PageLoading() {
  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/40 font-sans">
      <p className="text-sm text-muted-foreground">Loading…</p>
    </div>
  );
}