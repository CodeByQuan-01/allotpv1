"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { getAuthErrorMessage } from "@/lib/auth-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthError, AuthLinks } from "@/components/auth/auth-shell";
import { Turnstile } from "@/components/auth/turnstile";

const PRIMARY_BUTTON =
  "w-full bg-[#2563EB] text-white hover:bg-[#1d4ed8] disabled:opacity-60";

export function SignInForm({
  siteKey,
  callbackURL,
}: {
  siteKey: string;
  callbackURL?: string;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [unverified, setUnverified] = useState(false);
  const [resent, setResent] = useState(false);

  function resetCaptcha() {
    setToken(null);
    setCaptchaKey((k) => k + 1);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setUnverified(false);

    if (!token) {
      setError("Please complete the captcha check.");
      return;
    }

    setLoading(true);
    const { error: err } = await authClient.signIn.email({
      email: email.trim(),
      password,
      callbackURL,
      fetchOptions: {
        headers: { "x-captcha-response": token },
      },
    });
    setLoading(false);

    if (err) {
      if (err.code === "EMAIL_NOT_VERIFIED") {
        setUnverified(true);
        setError(null);
      } else {
        setError(getAuthErrorMessage(err));
      }
      // Turnstile tokens are single-use — remount the widget after any failure.
      resetCaptcha();
      return;
    }

    router.push(callbackURL || "/");
    router.refresh();
  }

  async function resendVerification() {
    setError(null);
    const { error: err } = await authClient.sendVerificationEmail({
      email: email.trim(),
    });
    if (err) {
      setError(getAuthErrorMessage(err));
      return;
    }
    setResent(true);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          autoComplete="email"
          required
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="password">Password</Label>
          <Link
            href="/forgot-password"
            className="text-xs text-muted-foreground underline hover:text-foreground"
          >
            Forgot password?
          </Link>
        </div>
        <Input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Your password"
          autoComplete="current-password"
          required
        />
      </div>

      {error && <AuthError message={error} />}

      {unverified && (
        <div className="space-y-2 rounded-md border border-border bg-muted/50 p-3 text-xs">
          <p className="text-muted-foreground">
            Your email isn&apos;t verified yet. Verify it to unlock deposits and
            orders.
          </p>
          {resent ? (
            <p className="font-medium">Verification email sent — check your inbox.</p>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              onClick={resendVerification}
            >
              Resend verification email
            </Button>
          )}
        </div>
      )}

      <Turnstile
        key={captchaKey}
        siteKey={siteKey}
        onToken={setToken}
        onError={() =>
          setError("Captcha failed to load. Refresh the page and try again.")
        }
      />

      <Button type="submit" className={PRIMARY_BUTTON} disabled={loading}>
        {loading ? "Signing in…" : "Sign in"}
      </Button>

      <AuthLinks>
        <span>New to AllOTP?</span>
        <Link href="/sign-up" className="underline hover:text-foreground">
          Create an account
        </Link>
      </AuthLinks>
    </form>
  );
}