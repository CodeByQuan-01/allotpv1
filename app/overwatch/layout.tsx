import type { ReactNode } from "react";
import { OverwatchGuard } from "@/components/overwatch/overwatch-guard";

/**
 * Overwatch admin console shell. The client-side guard (components/overwatch/
 * overwatch-guard.tsx) enforces session + staff role + 2FA, then renders the
 * internal-console banner, top nav, and the pinned KPI live strip around the
 * page content.
 */
export default function OverwatchLayout({ children }: { children: ReactNode }) {
  return <OverwatchGuard>{children}</OverwatchGuard>;
}
