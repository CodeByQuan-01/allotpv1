"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { EnvelopeSimple } from "@phosphor-icons/react";
import { authClient } from "@/lib/auth-client";
import { getAuthErrorMessage } from "@/lib/auth-errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthError } from "@/components/auth/auth-shell";
import { Turnstile } from "@/components/auth/turnstile";

const PRIMARY_BUTTON =
  "w-full bg-[#2563EB] text-white hover:bg-[#1d4ed8] disabled:opacity-60";

export function ForgotPasswordForm({ siteKey }: { siteKey: string }) {
  const [email, setEmail] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (!token) {
      setError("Please complete the captcha check.");
      return;
    }

    setLoading(true);
    // Better Auth builds the reset link as
    //   <baseURL>/reset-password/<token>?callbackURL=<redirectTo>
    // (an API route that validates the token, then redirects the browser to
    // <redirectTo>?token=<token> — or ?error=INVALID_TOKEN when invalid).
    // So we point redirectTo at our /reset-password page, which reads the
    // token from the query string.
    const { error: err } = await authClient.requestPasswordReset({
      email: email.trim(),
      redirectTo: `${window.location.origin}/reset-password`,
      fetchOptions: {
        headers: { "x-captcha-response": token },
      },
    });
    setLoading(false);

    if (err) {
      setError(getAuthErrorMessage(err));
      setToken(null);
      setCaptchaKey((k) => k + 1);
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <div className="space-y-4 text-center">
        <EnvelopeSimple size={40} weight="duotone" className="mx-auto text-[#2563EB]" />
        <p className="text-xs text-muted-foreground">
          If this email exists in our system, check your inbox for the reset
          link. (In dev, the link is printed to the server console.)
        </p>
        <Link href="/sign-in" className="text-xs underline hover:text-foreground">
          Back to sign in
        </Link>
      </div>
    );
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

      {error && <AuthError message={error} />}

      <Turnstile
        key={captchaKey}
        siteKey={siteKey}
        onToken={setToken}
        onError={() =>
          setError("Captcha failed to load. Refresh the page and try again.")
        }
      />

      <Button type="submit" className={PRIMARY_BUTTON} disabled={loading}>
        {loading ? "Sending…" : "Send reset link"}
      </Button>

      <p className="text-center text-xs text-muted-foreground">
        Remembered it?{" "}
        <Link href="/sign-in" className="underline hover:text-foreground">
          Sign in
        </Link>
      </p>
    </form>
  );
}