"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle, XCircle } from "@phosphor-icons/react";
import { authClient } from "@/lib/auth-client";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type State = "verifying" | "success" | "error" | "missing-token";

export function VerifyEmail() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const callbackURL = searchParams.get("callbackURL") ?? undefined;
  const [state, setState] = useState<State>(token ? "verifying" : "missing-token");

  useEffect(() => {
    if (!token) return;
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
  }, [token]);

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
        That link is invalid or has expired. Sign in and request a new
        verification email.
      </p>
      <Link href="/sign-in" className="text-xs underline hover:text-foreground">
        Back to sign in
      </Link>
    </div>
  );
}