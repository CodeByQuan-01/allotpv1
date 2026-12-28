"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { EnvelopeSimple, CheckCircle } from "@phosphor-icons/react";
import { authClient } from "@/lib/auth-client";
import { getAuthErrorMessage, isCaptchaError } from "@/lib/auth-errors";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthError, AuthLinks } from "@/components/auth/auth-shell";
import { Turnstile } from "@/components/auth/turnstile";

const PRIMARY_BUTTON =
  "w-full bg-[#2563EB] text-white hover:bg-[#1d4ed8] disabled:opacity-60";

export function SignUpForm({ siteKey }: { siteKey: string }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  function resetCaptcha() {
    setToken(null);
    setCaptchaKey((k) => k + 1);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError("Please enter your name.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (!token) {
      setError("Please complete the captcha check.");
      return;
    }

    setLoading(true);
    const { error: err } = await authClient.signUp.email({
      name: name.trim(),
      email: email.trim(),
      password,
      // The verification email links to Better Auth's API verify route, which
      // validates the token then redirects here (errors append ?error=<code>).
      callbackURL: `${window.location.origin}/verify-email?verified=1`,
      fetchOptions: {
        headers: { "x-captcha-response": token },
      },
    });
    setLoading(false);

    if (err) {
      setError(getAuthErrorMessage(err));
      // Turnstile tokens are single-use — remount the widget after any failure.
      resetCaptcha();
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <div className="space-y-4 text-center">
        <CheckCircle size={40} weight="duotone" className="mx-auto text-[#2563EB]" />
        <div className="space-y-1">
          <p className="text-sm font-medium">Check your email</p>
          <p className="text-xs text-muted-foreground">
            We sent a verification link to <span className="font-medium text-foreground">{email}</span>.
            Click it to verify your account, then sign in.
          </p>
          <p className="text-xs text-muted-foreground">
            (In dev, the link is printed to the server console — Mailpit UI at
            localhost:8025 once SMTP is wired.)
          </p>
        </div>
        <Link
          href="/sign-in"
          className={cn(buttonVariants({ variant: "outline" }), "w-full")}
        >
          Go to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="name">Name</Label>
        <Input
          id="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
          autoComplete="name"
          required
        />
      </div>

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
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="At least 8 characters"
          autoComplete="new-password"
          required
          minLength={8}
        />
      </div>

      {error && <AuthError message={error} />}

      <Turnstile
        key={captchaKey}
        siteKey={siteKey}
        onToken={setToken}
        onError={() => setError("Captcha failed to load. Refresh the page and try again.")}
      />

      <Button type="submit" className={PRIMARY_BUTTON} disabled={loading}>
        {loading ? "Creating account…" : "Create account"}
      </Button>

      <AuthLinks>
        <span className="inline-flex items-center gap-1">
          <EnvelopeSimple size={14} weight="regular" />
          You&apos;ll verify your email before ordering
        </span>
        <Link href="/sign-in" className="underline hover:text-foreground">
          Sign in
        </Link>
      </AuthLinks>
    </form>
  );
}