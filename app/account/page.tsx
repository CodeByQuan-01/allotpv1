"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  SignOut,
  UserCircle,
  EnvelopeSimple,
  CircleNotch,
  Key,
  CheckCircle,
  WarningCircle,
} from "@phosphor-icons/react";
import { authClient } from "@/lib/auth-client";
import { getAuthErrorMessage } from "@/lib/auth-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { TwoFactorSecurity } from "@/components/account/two-factor-security";

/** Session user with the custom staff fields Better Auth doesn't type. */
type SessionUser = {
  name?: string | null;
  email?: string | null;
  emailVerified?: boolean;
  role?: string | null;
  twoFactorEnabled?: boolean | null;
};

type SessionData = Awaited<ReturnType<typeof authClient.getSession>>["data"];

/** Roles eligible for the Overwatch console (and therefore for 2FA). */
const STAFF_ROLES = new Set(["support", "finance", "owner"]);
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

type PwFieldErrors = {
  current?: string;
  next?: string;
  confirm?: string;
};

export default function AccountPage() {
  const router = useRouter();
  const [session, setSession] = useState<SessionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [resent, setResent] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);

  // Change-password form state.
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwErrors, setPwErrors] = useState<PwFieldErrors>({});
  const [pwTouched, setPwTouched] = useState<Record<keyof PwFieldErrors, boolean>>(
    { current: false, next: false, confirm: false },
  );
  const [pwSubmitting, setPwSubmitting] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState(false);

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

  const user = (session?.user ?? null) as SessionUser | null;
  const isStaff = STAFF_ROLES.has(user?.role ?? "");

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

  function validatePassword(): PwFieldErrors {
    const errors: PwFieldErrors = {};
    if (!currentPassword) {
      errors.current = "Enter your current password.";
    }
    if (!newPassword) {
      errors.next = "Enter a new password.";
    } else if (newPassword.length < MIN_PASSWORD_LENGTH) {
      errors.next = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
    } else if (newPassword.length > MAX_PASSWORD_LENGTH) {
      errors.next = `Use no more than ${MAX_PASSWORD_LENGTH} characters.`;
    }
    if (!confirmPassword) {
      errors.confirm = "Re-enter the new password.";
    } else if (confirmPassword !== newPassword) {
      errors.confirm = "Passwords do not match.";
    }
    return errors;
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    if (pwSubmitting) return;
    setPwError(null);
    setPwSuccess(false);

    const errors = validatePassword();
    setPwErrors(errors);
    setPwTouched({ current: true, next: true, confirm: true });
    if (Object.keys(errors).length > 0) return;

    setPwSubmitting(true);
    try {
      const { error } = await authClient.changePassword({
        newPassword,
        currentPassword,
      });
      if (error) {
        setPwError(getAuthErrorMessage(error));
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwErrors({});
      setPwTouched({ current: false, next: false, confirm: false });
      setPwSuccess(true);
    } finally {
      setPwSubmitting(false);
    }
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

  const inputClass =
    "h-10 rounded-lg border-slate-200 bg-white text-sm text-[#0F172A] placeholder:text-slate-400 focus-visible:border-[#2563EB] focus-visible:ring-[#2563EB]/20 user-invalid:border-rose-500";

  return (
    <div className="flex min-h-svh flex-col items-center gap-6 bg-muted/40 px-4 py-16 font-sans">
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

      <div className="w-full max-w-md space-y-6">
        {/* Profile */}
        <Card className="[--card-spacing:--spacing(5)]">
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
                {resendError && (
                  <p className="text-destructive">{resendError}</p>
                )}
                {resent ? (
                  <p className="font-medium">
                    Verification email sent — check your inbox.
                  </p>
                ) : (
                  <Button variant="outline" size="sm" onClick={resendVerification}>
                    <EnvelopeSimple size={14} weight="regular" />
                    Resend verification email
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Change password */}
        <Card className="[--card-spacing:--spacing(5)]">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 font-sans text-base">
              <Key size={20} weight="duotone" />
              Password
            </CardTitle>
            <CardDescription>
              Update the password you use to sign in.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={changePassword} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="current-password" className="text-xs">
                  Current password
                </Label>
                <Input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    if (pwError || pwSuccess) {
                      setPwError(null);
                      setPwSuccess(false);
                    }
                  }}
                  onBlur={() => {
                    setPwTouched((t) => ({ ...t, current: true }));
                    setPwErrors(validatePassword());
                  }}
                  aria-invalid={pwTouched.current && !!pwErrors.current}
                  aria-describedby={
                    pwTouched.current && pwErrors.current
                      ? "current-password-error"
                      : undefined
                  }
                  className={inputClass}
                />
                {pwTouched.current && pwErrors.current && (
                  <p id="current-password-error" className="text-xs text-destructive">
                    {pwErrors.current}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-password" className="text-xs">
                  New password
                </Label>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (pwError || pwSuccess) {
                      setPwError(null);
                      setPwSuccess(false);
                    }
                  }}
                  onBlur={() => {
                    setPwTouched((t) => ({ ...t, next: true }));
                    setPwErrors(validatePassword());
                  }}
                  aria-invalid={pwTouched.next && !!pwErrors.next}
                  aria-describedby={
                    pwTouched.next && pwErrors.next
                      ? "new-password-error"
                      : "new-password-hint"
                  }
                  className={inputClass}
                />
                {pwTouched.next && pwErrors.next ? (
                  <p id="new-password-error" className="text-xs text-destructive">
                    {pwErrors.next}
                  </p>
                ) : (
                  <p id="new-password-hint" className="text-xs text-muted-foreground">
                    At least {MIN_PASSWORD_LENGTH} characters.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="confirm-password" className="text-xs">
                  Confirm new password
                </Label>
                <Input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (pwError || pwSuccess) {
                      setPwError(null);
                      setPwSuccess(false);
                    }
                  }}
                  onBlur={() => {
                    setPwTouched((t) => ({ ...t, confirm: true }));
                    setPwErrors(validatePassword());
                  }}
                  aria-invalid={pwTouched.confirm && !!pwErrors.confirm}
                  aria-describedby={
                    pwTouched.confirm && pwErrors.confirm
                      ? "confirm-password-error"
                      : undefined
                  }
                  className={inputClass}
                />
                {pwTouched.confirm && pwErrors.confirm && (
                  <p id="confirm-password-error" className="text-xs text-destructive">
                    {pwErrors.confirm}
                  </p>
                )}
              </div>

              {pwError && (
                <p
                  role="alert"
                  className="flex items-center gap-1.5 text-xs text-destructive"
                >
                  <WarningCircle size={14} weight="fill" aria-hidden="true" />
                  {pwError}
                </p>
              )}
              {pwSuccess && (
                <p
                  role="status"
                  className="flex items-center gap-1.5 text-xs font-medium text-emerald-700"
                >
                  <CheckCircle size={14} weight="fill" aria-hidden="true" />
                  Password updated.
                </p>
              )}

              <Button
                type="submit"
                disabled={pwSubmitting}
                className="h-10 w-full rounded-lg bg-[#2563EB] text-sm font-medium text-white hover:bg-[#1d4ed8] disabled:opacity-60"
              >
                {pwSubmitting ? "Updating…" : "Update password"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Staff-only 2FA */}
        {isStaff && (
          <Card className="[--card-spacing:--spacing(5)]">
            <CardContent className="pt-6">
              <TwoFactorSecurity
                initiallyEnabled={!!user?.twoFactorEnabled}
              />
            </CardContent>
          </Card>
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
      </div>

      <p className="text-center text-xs text-muted-foreground">
        <Link href="/wallet" className="underline hover:text-foreground">
          Go to wallet
        </Link>
      </p>
    </div>
  );
}