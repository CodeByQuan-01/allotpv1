"use client";

import Link from "next/link";
import {
  Coins,
  ShoppingCart,
  UserCircle,
  Wallet as WalletIcon,
} from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

type QuickAction = {
  href: string | null;
  label: string;
  description: string;
  icon: Icon;
};

const ACTIONS: QuickAction[] = [
  {
    href: "/wallet",
    label: "Wallet",
    description: "Balance & transactions",
    icon: WalletIcon,
  },
  {
    href: "/deposit",
    label: "Deposit",
    description: "Add money with bank transfer",
    icon: Coins,
  },
  {
    href: null, // Orders ship after the wallet is live — disabled tile.
    label: "Orders",
    description: "Coming soon",
    icon: ShoppingCart,
  },
  {
    href: "/account",
    label: "Account",
    description: "Profile & security",
    icon: UserCircle,
  },
];

/**
 * 2×2 (mobile) / 4-up (desktop) shortcut grid on the dashboard. The Orders
 * tile renders a disabled button with a "coming soon" note until the order
 * flow ships.
 */
export function QuickActions() {
  return (
    <section aria-labelledby="quick-actions-heading">
      <h2 id="quick-actions-heading" className="sr-only">
        Quick actions
      </h2>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {ACTIONS.map(({ href, label, description, icon: ActionIcon }) => {
          const inner = (
            <>
              <ActionIcon size={20} weight="duotone" aria-hidden="true" className="text-[#2563EB]" />
              <span className="mt-2 block text-sm font-medium">{label}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {description}
              </span>
            </>
          );

          return (
            <li key={label}>
              {href ? (
                <Link
                  href={href}
                  className={cn(
                    "block rounded-xl border border-border bg-card p-4 transition-colors",
                    "hover:border-[#2563EB]/40 hover:bg-muted/50",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]",
                  )}
                >
                  {inner}
                </Link>
              ) : (
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  className={cn(
                    "block w-full cursor-not-allowed rounded-xl border border-dashed border-border bg-card/60 p-4 text-left opacity-70",
                  )}
                >
                  {inner}
                  <span className="sr-only">Coming soon — not available yet</span>
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}