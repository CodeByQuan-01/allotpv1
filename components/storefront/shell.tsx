import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";

/**
 * Lightweight chrome for the public storefront pages (/services, /services/[app],
 * /smm, /smm/order) and the signed-in orders page. Mirrors the signed-in
 * AppShell header but adds the storefront navigation links.
 */

const NAV_LINKS = [
  { href: "/services", label: "OTP Services", section: "services" },
  { href: "/smm", label: "SMM Growth", section: "smm" },
  { href: "/orders", label: "Orders", section: "orders" },
  { href: "/wallet", label: "Wallet", section: "wallet" },
] as const;

export type StorefrontSection =
  | (typeof NAV_LINKS)[number]["section"]
  | "dashboard"
  | "deposit";

export function StorefrontShell({
  children,
  active,
  backHref,
  backLabel,
  maxWidthClass = "max-w-5xl",
}: {
  children: ReactNode;
  /** Highlight the current section in the header nav. */
  active?: StorefrontSection;
  /** Optional back link shown top-right instead of the Dashboard button. */
  backHref?: string;
  backLabel?: string;
  maxWidthClass?: string;
}) {
  return (
    <div className="flex min-h-svh flex-col bg-muted/40 font-sans">
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-4 px-4">
          <div className="flex min-w-0 items-center gap-5">
            <Link
              href="/"
              className="flex shrink-0 items-center gap-2"
              aria-label="AllOTP home"
            >
              <svg
                viewBox="0 0 64 64"
                fill="currentColor"
                className="size-8 shrink-0"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M14.76 35.04 L24.95 12.2 L30.96 30.71 L29.02 35.04Z M11.47 42.4 L14.06 36.6 L28.32 36.6 L25.73 42.4Z M6.24 54.08 L10.77 43.96 L25.03 43.96 L20.5 54.08Z M26 9.92 L38 9.92 L57.76 54.08 L43.5 54.08 L38.27 42.4 L27.53 42.4 L30.12 36.6 L35.68 36.6 L32 28.38Z" />
              </svg>
              <span className="text-lg font-bold tracking-tight">AllOTP</span>
            </Link>
            <nav aria-label="Storefront" className="hidden items-center gap-1 sm:flex">
              {NAV_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active === link.section ? "page" : undefined}
                  className={cn(
                    "rounded-md px-2.5 py-1.5 text-sm transition-colors",
                    active === link.section
                      ? "bg-muted font-medium text-foreground"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  {link.label}
                </Link>
              ))}
            </nav>
          </div>
          {backHref ? (
            <Link
              href={backHref}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeftIcon size={14} weight="bold" />
              {backLabel ?? "Back"}
            </Link>
          ) : (
            <Link
              href="/dashboard"
              className="shrink-0 rounded-md text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Dashboard
            </Link>
          )}
        </div>
        {/* Mobile nav row */}
        <nav
          aria-label="Storefront mobile"
          className="flex items-center gap-1 overflow-x-auto border-t border-border px-4 py-2 sm:hidden"
        >
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active === link.section ? "page" : undefined}
              className={cn(
                "shrink-0 rounded-md px-2.5 py-1 text-xs transition-colors",
                active === link.section
                  ? "bg-muted font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </header>
      <main
        className={cn("mx-auto w-full flex-1 px-4 py-8 md:py-10", maxWidthClass)}
      >
        {children}
      </main>
    </div>
  );
}
