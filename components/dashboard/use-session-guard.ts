"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

type SessionData = Awaited<ReturnType<typeof authClient.getSession>>["data"];

/**
 * Client-side auth guard (same pattern as app/account/page.tsx): fetch the
 * cookie session on mount; when signed out, bounce to /sign-in with a
 * callbackURL that returns the user to `redirectTo` after sign-in.
 *
 * Returns `loading` while the session is unknown (render a lightweight
 * loading state) and `session` once confirmed.
 */
export function useSessionGuard(redirectTo: string) {
  const router = useRouter();
  const [session, setSession] = useState<SessionData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    authClient.getSession().then(({ data }) => {
      if (!active) return;
      if (!data?.user) {
        router.replace(
          `/sign-in?callbackURL=${encodeURIComponent(redirectTo)}`,
        );
        return;
      }
      setSession(data);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [router, redirectTo]);

  return { session, loading };
}