"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle, XCircle } from "@phosphor-icons/react";
import { authClient } from "@/lib/auth-client";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type State = "verifying" | "success" | "error" | "missing-token";

const ERROR_MESSAGES: Record<string, string> = {
  TOKEN_EXPIRED: "That verification link has expired. Sign in and request a new one.",
  INVALID_TOKEN: "That verification link is invalid. Sign in and request a new one.",
  USER_NOT_FOUND: "We couldn't find an account for that link. Try signing in instead.",
  INVALID_USER: "That link belongs to a different account. Try signing in instead.",
};

/**
 * Handles three entry points:
 * 1. Better Auth's API verify route redirects here after the user clicks the
 *    email link: ?verified=1 on success, ?verified=1&error=<code> on failure
 *    (the sign-up form sets callbackURL=/verify-email?verified=1).
 * 2. A direct link with ?token=... — we verify client-side via the API.
 * 3. Anything else — missing-token state.
 */
export function VerifyEmail() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const verified = searchParams.get("verified");
  const errorParam = searchParams.get("error");
  const callbackURL = searchParams.get("callbackURL") ?? undefined;

  const initialState: State = errorParam
    ? "error"
    : verified
      ? "success"
      : token
        ? "verifying"
        : "missing-token";
  const [state, setState] = useState<State>(initialState);

  useEffect(() => {
    // Only client-side verification when we actually have a token.
    if (errorParam || verified || !token) return;
    let active = true;
    authClient
      .verifyEmail({ query: { token } })
      .then(({ error }) => {
        if (!active) return;
        setState(error ? "error" : "success");
      })
      .catch(() => {
        if (active) setState("error");
      });
    return () => {
      active = false;
    };
  }, [token, errorParam, verified]);

  if (state === "verifying") {
    return (
      <div className="space-y-2 text-center">
        <p className="text-sm text-muted-foreground">Verifying your email…</p>
      </div>
    );
  }

  if (state === "success") {
    return (
      <div className="space-y-4 text-center">
        <CheckCircle size={40} weight="duotone" className="mx-auto text-emerald-600" />
        <p className="text-sm font-medium">Email verified</p>
        <p className="text-xs text-muted-foreground">
          Your account is ready. You can now deposit and order.
        </p>
        <Link
          href={callbackURL || "/sign-in"}
          className={cn(
            buttonVariants(),
            "w-full bg-[#2563EB] text-white hover:bg-[#1d4ed8]",
          )}
        >
          Continue
        </Link>
      </div>
    );
  }

  if (state === "missing-token") {
    return (
      <div className="space-y-4 text-center">
        <XCircle size={40} weight="duotone" className="mx-auto text-destructive" />
        <p className="text-xs text-muted-foreground">
          This verification link is missing its token. Open the link from your
          verification email.
        </p>
        <Link href="/sign-in" className="text-xs underline hover:text-foreground">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-center">
      <XCircle size={40} weight="duotone" className="mx-auto text-destructive" />
      <p className="text-sm font-medium">Verification failed</p>
      <p className="text-xs text-muted-foreground">
        {errorParam
          ? ERROR_MESSAGES[errorParam] ??
            "That verification link is invalid or has expired. Sign in and request a new one."
          : "That link is invalid or has expired. Sign in and request a new verification email."}
      </p>
      <Link href="/sign-in" className="text-xs underline hover:text-foreground">
        Back to sign in
      </Link>
    </div>
  );
}