"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SignOut, UserCircle, EnvelopeSimple, CircleNotch } from "@phosphor-icons/react";
import { authClient } from "@/lib/auth-client";
import { getAuthErrorMessage } from "@/lib/auth-errors";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type SessionData = Awaited<ReturnType<typeof authClient.getSession>>["data"];

export default function AccountPage() {
  const router = useRouter();
  const [session, setSession] = useState<SessionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [resent, setResent] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    authClient.getSession().then(({ data }) => {
      if (!active) return;
      if (!data?.user) {
        router.replace("/sign-in?callbackURL=/account");
        return;
      }
      setSession(data);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [router]);

  async function signOut() {
    setSigningOut(true);
    await authClient.signOut();
    router.push("/");
    router.refresh();
  }

  async function resendVerification() {
    if (!session?.user.email) return;
    setResendError(null);
    const { error } = await authClient.sendVerificationEmail({
      email: session.user.email,
    });
    if (error) {
      setResendError(getAuthErrorMessage(error));
      return;
    }
    setResent(true);
  }

  if (loading) {
    return (
      <div className="flex min-h-svh items-center justify-center px-4 font-sans">
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center gap-5 text-center"
        >
          <span
            className="relative flex h-14 w-14 items-center justify-center"
            aria-hidden="true"
          >
            <span className="absolute inset-0 animate-pulse rounded-full bg-[#2563EB]/10" />
            <CircleNotch
              size={30}
              weight="bold"
              className="relative animate-spin text-[#2563EB]"
            />
          </span>
          <div className="space-y-1.5">
            <p className="text-sm font-semibold tracking-tight">
              Loading your account…
            </p>
            <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
              Verifying your session — this only takes a moment.
            </p>
          </div>
          <span className="sr-only">Loading, please wait…</span>
        </div>
      </div>
    );
  }

  const user = session?.user;

  return (
    <div className="flex min-h-svh flex-col items-center gap-8 bg-muted/40 px-4 py-16 font-sans">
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

      <Card className="w-full max-w-md [--card-spacing:--spacing(5)]">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 font-sans text-base">
            <UserCircle size={20} weight="duotone" />
            My account
          </CardTitle>
          <CardDescription>Profile and security settings.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <dl className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">Name</dt>
              <dd className="font-medium">{user?.name}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">Email</dt>
              <dd className="font-medium">{user?.email}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">Email status</dt>
              <dd>
                {user?.emailVerified ? (
                  <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">
                    Verified
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                    Not verified
                  </span>
                )}
              </dd>
            </div>
          </dl>

          {!user?.emailVerified && (
            <div className="space-y-2 rounded-md border border-border bg-muted/50 p-3 text-xs">
              <p className="text-muted-foreground">
                Verify your email to unlock deposits and orders.
              </p>
              {resendError && <p className="text-destructive">{resendError}</p>}
              {resent ? (
                <p className="font-medium">Verification email sent — check your inbox.</p>
              ) : (
                <Button variant="outline" size="sm" onClick={resendVerification}>
                  <EnvelopeSimple size={14} weight="regular" />
                  Resend verification email
                </Button>
              )}
            </div>
          )}

          <Button
            variant="outline"
            className="w-full"
            onClick={signOut}
            disabled={signingOut}
          >
            <SignOut size={16} weight="regular" />
            {signingOut ? "Signing out…" : "Sign out"}
          </Button>
        </CardContent>
      </Card>

      <p className="text-center text-xs text-muted-foreground">
        <Link href="/wallet" className="underline hover:text-foreground">
          Go to wallet
        </Link>
      </p>
    </div>
  );
}