"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  SquaresFour,
  Receipt,
  ArrowsLeftRight,
  Broadcast,
  FileText,
  ShieldWarning,
  ShieldCheck,
} from "@phosphor-icons/react";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { KpiStrip } from "@/components/overwatch/kpi-strip";

type OverwatchSessionUser = {
  email?: string | null;
  role?: string | null;
  twoFactorEnabled?: boolean | null;
};

const STAFF_ROLES = new Set(["support", "finance", "owner"]);

const NAV_LINKS = [
  { href: "/overwatch", label: "Overview", icon: SquaresFour },
  { href: "/overwatch/refunds", label: "Refunds", icon: Receipt },
  { href: "/overwatch/fx", label: "FX & Repricing", icon: ArrowsLeftRight },
  { href: "/overwatch/providers", label: "Providers", icon: Broadcast },
  { href: "/overwatch/audit", label: "Audit", icon: FileText },
] as const;

type GuardState = "loading" | "ok" | "restricted";

/**
 * Client-side gate for the whole /overwatch tree:
 *  - no session            → redirect to /sign-in?callbackURL=/overwatch
 *  - role ∉ staff OR !2FA  → "Restricted" state (no redirect — the user is
 *                            signed in, just not eligible for Overwatch)
 *  - else                  → render the console chrome + children
 */
export function OverwatchGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<GuardState>("loading");
  const [user, setUser] = useState<OverwatchSessionUser | null>(null);

  useEffect(() => {
    let active = true;
    authClient.getSession().then(({ data }) => {
      if (!active) return;
      if (!data?.user) {
        router.replace("/sign-in?callbackURL=/overwatch");
        return;
      }
      const u = data.user as OverwatchSessionUser;
      setUser(u);
      if (!STAFF_ROLES.has(u.role ?? "") || !u.twoFactorEnabled) {
        setState("restricted");
        return;
      }
      setState("ok");
    });
    return () => {
      active = false;
    };
  }, [router]);

  if (state === "loading") {
    return (
      <div className="dark min-h-svh bg-slate-950 text-slate-100">
        <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-8">
          <Skeleton className="h-8 w-48 bg-slate-800" />
          <Skeleton className="h-14 w-full bg-slate-800" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-40 bg-slate-800" />
            <Skeleton className="h-40 bg-slate-800" />
            <Skeleton className="h-40 bg-slate-800" />
          </div>
          <p className="text-xs text-slate-500">Checking Overwatch access…</p>
        </div>
      </div>
    );
  }

  if (state === "restricted") {
    return (
      <div className="dark flex min-h-svh items-center justify-center bg-slate-950 px-4 text-slate-100">
        <div className="w-full max-w-md rounded-lg border border-slate-800 bg-slate-900/60 p-6 text-center">
          <ShieldWarning size={32} weight="duotone" className="mx-auto text-amber-400" />
          <h1 className="mt-3 text-lg font-semibold">Restricted</h1>
          <p className="mt-2 text-sm text-slate-400">
            Overwatch requires a staff account (role support, finance, or
            owner) <strong className="text-slate-200">with 2FA enabled</strong>.
            Your account does not currently meet both requirements.
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Signed in as {user?.email ?? "unknown"} — enable two-factor
            authentication in your account settings, or ask an owner to grant a
            staff role.
          </p>
          <div className="mt-4 flex justify-center gap-3">
            <Link
              href="/sign-in?callbackURL=/overwatch"
              className="rounded-full border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Sign in again
            </Link>
            <Link
              href="/"
              className="rounded-full px-4 py-2 text-xs font-medium text-slate-400 hover:text-slate-200"
            >
              Back to AllOTP
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="dark min-h-svh bg-slate-950 text-slate-100">
      {/* Internal-console notice */}
      <div className="border-b border-amber-900/50 bg-amber-950/40 px-4 py-1.5 text-center text-[11px] text-amber-300">
        Internal console — provider names visible by design. Never surface
        these to customer UIs.
      </div>

      {/* Top nav */}
      <header className="border-b border-slate-800 bg-slate-950">
        <nav
          aria-label="Overwatch"
          className="mx-auto flex w-full max-w-6xl items-center gap-1 overflow-x-auto px-4 py-2"
        >
          <span className="mr-3 flex shrink-0 items-center gap-2 text-sm font-semibold tracking-tight">
            <ShieldCheck size={18} weight="duotone" className="text-emerald-400" />
            Overwatch
          </span>
          {NAV_LINKS.map(({ href, label, icon: Icon }) => {
            const active =
              href === "/overwatch"
                ? pathname === "/overwatch"
                : pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "bg-slate-800 text-slate-100"
                    : "text-slate-400 hover:bg-slate-900 hover:text-slate-200",
                )}
              >
                <Icon size={14} weight="regular" />
                {label}
              </Link>
            );
          })}
        </nav>
      </header>

      {/* Pinned KPI live strip (sticky under the nav) */}
      <KpiStrip />

      <main className="mx-auto w-full max-w-6xl px-4 py-8">{children}</main>
    </div>
  );
}
