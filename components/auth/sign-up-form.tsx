"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CircleNotch,
  EnvelopeSimple,
  Eye,
  EyeSlash,
} from "@phosphor-icons/react";
import { authClient } from "@/lib/auth-client";
import { getAuthErrorMessage } from "@/lib/auth-errors";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthError } from "@/components/auth/auth-shell";
import { Turnstile } from "@/components/auth/turnstile";
import { MailReveal } from "@/components/auth/mail-reveal";

type SignUpFormProps = {
  siteKey: string;
  /** Relative destination after Google sign-up/sign-in. Defaults to "/dashboard". */
  googleCallbackURL?: string;
  /** Optional error forwarded from server page searchParams on OAuth redirect. */
  initialError?: string | null;
  /**
   * Whether Google OAuth is configured server-side (both GOOGLE_CLIENT_ID and
   * GOOGLE_CLIENT_SECRET set — mirrors lib/auth.ts). The button is hidden when
   * false so we never offer a sign-up option the backend will reject.
   */
  googleEnabled?: boolean;
};

type FieldErrors = {
  name?: string;
  email?: string;
  password?: string;
  captcha?: string;
};

type VerificationSession = {
  sentEmail: string;
  resendCount: number;
  cooldownUntil: number;
  savedAt: number;
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PASSWORD_LENGTH = 128;

// UX cooldown ladder: 60s after signup, then 2m -> 5m -> locked.
// Enforce true rate limits on the server (Better Auth rateLimit / captcha).
const RESEND_COOLDOWNS_SEC = [60, 120, 300] as const;
const MAX_RESENDS = RESEND_COOLDOWNS_SEC.length;
const STORAGE_KEY = "allotp_signup_verification";
const STORAGE_TTL_MS = 30 * 60 * 1000;

const INPUT_CLASS =
  "h-10 rounded-lg border-slate-200 bg-white text-[#0F172A] placeholder:text-slate-400 focus-visible:border-[#2563EB] focus-visible:ring-[#2563EB]/20";
const PRIMARY_BUTTON_CLASS =
  "h-10 w-full rounded-lg bg-[#2563EB] font-medium text-white shadow-none hover:bg-[#1d4ed8] disabled:opacity-60";

function getSafeCallbackPath(path: string): string {
  return path.startsWith("/") && !path.startsWith("//") ? path : "/dashboard";
}

function getEmailProvider(email: string): "gmail" | "outlook" | null {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  if (domain === "gmail.com" || domain === "googlemail.com") return "gmail";
  if (
    domain === "outlook.com" ||
    domain === "hotmail.com" ||
    domain === "live.com" ||
    domain === "msn.com"
  ) {
    return "outlook";
  }
  return null;
}

function formatCountdown(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function getSecondsRemaining(cooldownUntil: number): number {
  return Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
}

function readVerificationSession(): VerificationSession | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VerificationSession>;
    if (
      typeof parsed.sentEmail !== "string" ||
      !EMAIL_REGEX.test(parsed.sentEmail) ||
      typeof parsed.resendCount !== "number" ||
      !Number.isInteger(parsed.resendCount) ||
      typeof parsed.cooldownUntil !== "number" ||
      typeof parsed.savedAt !== "number"
    ) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    if (Date.now() - parsed.savedAt > STORAGE_TTL_MS) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return {
      sentEmail: parsed.sentEmail,
      resendCount: Math.min(Math.max(parsed.resendCount, 0), MAX_RESENDS),
      cooldownUntil: parsed.cooldownUntil,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

function writeVerificationSession(session: VerificationSession): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

function clearVerificationSession(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage restrictions.
  }
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

function GmailIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M3.5 19.5h2.7V11L2 7.8v10.2c0 .83.67 1.5 1.5 1.5z"
      />
      <path
        fill="#34A853"
        d="M17.8 19.5h2.7c.83 0 1.5-.67 1.5-1.5V7.8L17.8 11v8.5z"
      />
      <path
        fill="#FBBC04"
        d="M17.8 11L22 7.8V6.1c0-1.48-1.69-2.33-2.88-1.44L17.8 5.65V11z"
      />
      <path
        fill="#EA4335"
        d="M6.2 11V5.65L12 10l5.8-4.35V11L12 15.35 6.2 11z"
      />
      <path
        fill="#C5221F"
        d="M2 6.1v1.7L6.2 11V5.65l-1.32-.99C3.69 3.77 2 4.62 2 6.1z"
      />
    </svg>
  );
}

function OutlookIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <rect x="8.5" y="4.5" width="13.5" height="15" rx="1.8" fill="#0078D4" />
      <path
        d="M8.5 7.4l6.75 4.4L22 7.4v10.3a1.8 1.8 0 0 1-1.8 1.8H10.3a1.8 1.8 0 0 1-1.8-1.8V7.4z"
        fill="#28A8EA"
      />
      <path
        d="M8.5 11.2l6.75 4.3L22 11.2v6.5a1.8 1.8 0 0 1-1.8 1.8H10.3a1.8 1.8 0 0 1-1.8-1.8v-6.5z"
        fill="#0364B8"
      />
      <rect x="2" y="6.5" width="10.5" height="11" rx="1.8" fill="#0F6CBD" />
      <path
        d="M7.25 9.1c1.66 0 2.75 1.21 2.75 2.9 0 1.7-1.09 2.9-2.75 2.9S4.5 13.7 4.5 12c0-1.69 1.09-2.9 2.75-2.9zm0 1.38c-.82 0-1.3.66-1.3 1.52 0 .87.48 1.52 1.3 1.52s1.3-.65 1.3-1.52c0-.86-.48-1.52-1.3-1.52z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function getPasswordStrength(password: string) {
  if (password.length < 8) {
    return { score: 1, label: "At least 8 characters", color: "bg-rose-500" };
  }
  let score = 1;
  if (password.length >= 12) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password) || /[^A-Za-z0-9]/.test(password)) score += 1;

  if (score === 2) return { score, label: "Fair", color: "bg-amber-500" };
  if (score === 3) return { score, label: "Good", color: "bg-[#2563EB]" };
  if (score >= 4) return { score: 4, label: "Strong", color: "bg-emerald-500" };
  return { score: 1, label: "Weak", color: "bg-rose-500" };
}

export function SignUpForm({
  siteKey,
  googleCallbackURL = "/dashboard",
  initialError = null,
  googleEnabled = false,
}: SignUpFormProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [token, setToken] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);

  const [error, setError] = useState<string | null>(initialError);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pending, setPending] = useState<"email" | "google" | null>(null);

  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [resendCount, setResendCount] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [remainingSec, setRemainingSec] = useState(0);
  const [resendState, setResendState] = useState<"idle" | "sending" | "sent">(
    "idle"
  );
  const [resendError, setResendError] = useState<string | null>(null);

  const submittingRef = useRef(false);
  const resendingRef = useRef(false);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const shouldFocusEmailRef = useRef(false);

  const isBusy = pending !== null;
  const maxResendsReached = resendCount >= MAX_RESENDS;
  const strength = password.length > 0 ? getPasswordStrength(password) : null;

  // Restore recent verification screen on same-tab refresh (SSR-safe).
  useEffect(() => {
    const saved = readVerificationSession();
    if (!saved) return;
    setSentEmail(saved.sentEmail);
    setResendCount(saved.resendCount);
    setCooldownUntil(saved.cooldownUntil);
    setRemainingSec(getSecondsRemaining(saved.cooldownUntil));
  }, []);

  // Drift-free epoch countdown ticker.
  useEffect(() => {
    if (!sentEmail || cooldownUntil <= 0) {
      setRemainingSec(0);
      return;
    }

    const sync = () => {
      const next = getSecondsRemaining(cooldownUntil);
      setRemainingSec(next);
      return next;
    };

    if (sync() <= 0) return;

    const id = window.setInterval(() => {
      if (sync() <= 0) {
        window.clearInterval(id);
      }
    }, 1000);

    return () => window.clearInterval(id);
  }, [sentEmail, cooldownUntil]);

  // Focus email input only when explicitly returning from "Change email".
  useEffect(() => {
    if (!sentEmail && shouldFocusEmailRef.current) {
      shouldFocusEmailRef.current = false;
      emailInputRef.current?.focus();
    }
  }, [sentEmail]);

  function clearFieldError(field: keyof FieldErrors) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function resetCaptcha() {
    setToken(null);
    setCaptchaKey((k) => k + 1);
  }

  function persistVerification(
    targetEmail: string,
    nextResendCount: number,
    nextCooldownUntil: number
  ) {
    setSentEmail(targetEmail);
    setResendCount(nextResendCount);
    setCooldownUntil(nextCooldownUntil);
    setRemainingSec(getSecondsRemaining(nextCooldownUntil));
    writeVerificationSession({
      sentEmail: targetEmail,
      resendCount: nextResendCount,
      cooldownUntil: nextCooldownUntil,
      savedAt: Date.now(),
    });
  }

  function handleChangeEmail() {
    clearVerificationSession();
    setSentEmail(null);
    setResendCount(0);
    setCooldownUntil(0);
    setRemainingSec(0);
    setResendState("idle");
    setResendError(null);
    setError(null);
    setFieldErrors({});
    setPassword("");
    setShowPassword(false);
    resetCaptcha();
    shouldFocusEmailRef.current = true;
  }

  async function handleGoogleSignUp() {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setError(null);
    setFieldErrors({});
    setPending("google");

    try {
      const { error: err } = await authClient.signIn.social({
        provider: "google",
        callbackURL: getSafeCallbackPath(googleCallbackURL),
        errorCallbackURL: "/sign-up?error=google_oauth",
      });
      if (err) {
        setError(getAuthErrorMessage(err));
        setPending(null);
        submittingRef.current = false;
      }
      // On success Better Auth redirects the browser; keep spinner active.
    } catch {
      setError("Could not connect to Google. Please try again.");
      setPending(null);
      submittingRef.current = false;
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (submittingRef.current) return;

    setError(null);

    const trimmedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const nextErrors: FieldErrors = {};

    if (!trimmedName) {
      nextErrors.name = "Please enter your name.";
    }
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      nextErrors.email = "Enter a valid email address.";
    }
    if (password.length < 8) {
      nextErrors.password = "Password must be at least 8 characters.";
    } else if (password.length > MAX_PASSWORD_LENGTH) {
      nextErrors.password = `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`;
    }
    if (!token) {
      nextErrors.captcha = "Please complete the security check.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setPending("email");

    try {
      const { error: err } = await authClient.signUp.email({
        name: trimmedName,
        email: normalizedEmail,
        password,
        callbackURL: `${window.location.origin}/verify-email?verified=1`,
        fetchOptions: {
          headers: { "x-captcha-response": token! },
        },
      });

      if (err) {
        setError(getAuthErrorMessage(err));
        resetCaptcha();
        return;
      }

      const nextCooldownUntil = Date.now() + RESEND_COOLDOWNS_SEC[0] * 1000;
      setEmail(normalizedEmail);
      setPassword("");
      setShowPassword(false);
      setResendState("idle");
      setResendError(null);
      persistVerification(normalizedEmail, 0, nextCooldownUntil);
    } catch {
      setError("Network error. Please check your connection and try again.");
      resetCaptcha();
    } finally {
      submittingRef.current = false;
      setPending(null);
    }
  }

  async function handleResend() {
    if (
      !sentEmail ||
      resendingRef.current ||
      maxResendsReached ||
      getSecondsRemaining(cooldownUntil) > 0
    ) {
      return;
    }

    resendingRef.current = true;
    setResendError(null);
    setResendState("sending");

    try {
      const { error: err } = await authClient.sendVerificationEmail({
        email: sentEmail,
        callbackURL: `${window.location.origin}/verify-email?verified=1`,
      });

      if (err) {
        setResendError(getAuthErrorMessage(err));
        setResendState("idle");
        // If server responds with 429 Too Many Requests, pause clicks for 60s.
        if (err.status === 429) {
          persistVerification(sentEmail, resendCount, Date.now() + 60_000);
        }
        return;
      }

      const nextCount = resendCount + 1;
      const nextCooldownSec =
        RESEND_COOLDOWNS_SEC[
          Math.min(nextCount, RESEND_COOLDOWNS_SEC.length - 1)
        ];
      const nextCooldownUntil =
        nextCount >= MAX_RESENDS ? 0 : Date.now() + nextCooldownSec * 1000;

      setResendState("sent");
      persistVerification(sentEmail, nextCount, nextCooldownUntil);
    } catch {
      setResendError("Could not resend the link. Please try again.");
      setResendState("idle");
    } finally {
      resendingRef.current = false;
    }
  }

  if (sentEmail) {
    const provider = getEmailProvider(sentEmail);

    return (
      <div className="space-y-5 text-center">
        <MailReveal />

        <div className="space-y-2">
          <h2 className="text-lg font-semibold tracking-tight text-[#0F172A]">
            Check your email
          </h2>
          <p className="text-sm leading-relaxed text-slate-600">
            We sent a verification link from{" "}
            <span className="font-medium text-[#0F172A]">AllOTP</span> to
          </p>
          <div className="flex flex-col items-center gap-1 pt-0.5">
            <span className="max-w-full truncate rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-[#0F172A]">
              {sentEmail}
            </span>
            <button
              type="button"
              onClick={handleChangeEmail}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition-colors hover:text-[#2563EB]"
            >
              <ArrowLeft size={12} weight="bold" />
              Wrong email? Change it
            </button>
          </div>
          {process.env.NODE_ENV === "development" && (
            <p className="pt-1 text-xs text-slate-400">
              Dev note: link is logged to the server console (or Mailpit at
              localhost:8025).
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <a
            href="https://mail.google.com/"
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-10 gap-2 rounded-lg text-xs font-medium shadow-none transition-colors",
              provider === "gmail"
                ? "border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE]"
                : "border-slate-200 bg-white text-[#0F172A] hover:bg-slate-50"
            )}
          >
            <GmailIcon />
            Open Gmail
          </a>

          <a
            href="https://outlook.live.com/mail/0/inbox"
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-10 gap-2 rounded-lg text-xs font-medium shadow-none transition-colors",
              provider === "outlook"
                ? "border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE]"
                : "border-slate-200 bg-white text-[#0F172A] hover:bg-slate-50"
            )}
          >
            <OutlookIcon />
            Open Outlook
          </a>
        </div>

        {resendError && <AuthError message={resendError} />}
        {resendState === "sent" && !resendError && (
          <p
            role="status"
            aria-live="polite"
            className="text-xs font-medium text-emerald-600"
          >
            A fresh verification link has been sent.
          </p>
        )}

        <div className="space-y-3 pt-0.5">
          <Link
            href="/sign-in"
            onClick={clearVerificationSession}
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-10 w-full rounded-lg border-slate-200 font-medium text-[#0F172A] shadow-none hover:bg-slate-50"
            )}
          >
            Go to sign in
          </Link>

          <p className="text-xs text-slate-500" aria-live="polite">
            {maxResendsReached ? (
              "Maximum resends reached. Check your spam folder or try again later."
            ) : resendState === "sending" ? (
              "Sending a new verification email…"
            ) : remainingSec > 0 ? (
              <>
                Didn&apos;t get an email?{" "}
                <span className="font-medium tabular-nums text-slate-400">
                  Resend in {formatCountdown(remainingSec)}
                </span>
              </>
            ) : (
              <>
                Didn&apos;t get an email?{" "}
                <button
                  type="button"
                  onClick={handleResend}
                  className="font-medium text-[#2563EB] hover:underline focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
                >
                  Resend
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {googleEnabled && (
        <>
          <Button
            type="button"
            variant="outline"
            onClick={handleGoogleSignUp}
            disabled={isBusy}
            className="h-10 w-full gap-2.5 rounded-lg border-slate-200 bg-white font-medium text-[#0F172A] shadow-none hover:bg-slate-50 disabled:opacity-60"
          >
            {pending === "google" ? (
              <CircleNotch size={16} className="animate-spin text-slate-500" />
            ) : (
              <GoogleIcon />
            )}
            {pending === "google"
              ? "Redirecting to Google…"
              : "Continue with Google"}
          </Button>

          <div className="relative flex items-center">
            <div className="w-full border-t border-slate-200" />
            <span className="shrink-0 bg-white px-3 text-xs text-slate-400">
              or sign up with email
            </span>
            <div className="w-full border-t border-slate-200" />
          </div>
        </>
      )}

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="name" className="text-sm font-medium text-[#0F172A]">
            Name
          </Label>
          <Input
            id="name"
            name="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              clearFieldError("name");
            }}
            placeholder="Your full name"
            autoComplete="name"
            disabled={isBusy}
            aria-invalid={Boolean(fieldErrors.name)}
            aria-describedby={fieldErrors.name ? "name-error" : undefined}
            className={cn(
              INPUT_CLASS,
              fieldErrors.name &&
                "border-rose-500 focus-visible:border-rose-500 focus-visible:ring-rose-500/20"
            )}
          />
          {fieldErrors.name && (
            <p id="name-error" className="text-xs text-rose-600">
              {fieldErrors.name}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="email" className="text-sm font-medium text-[#0F172A]">
            Email
          </Label>
          <Input
            ref={emailInputRef}
            id="email"
            name="email"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              clearFieldError("email");
            }}
            placeholder="you@example.com"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            disabled={isBusy}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "email-error" : undefined}
            className={cn(
              INPUT_CLASS,
              fieldErrors.email &&
                "border-rose-500 focus-visible:border-rose-500 focus-visible:ring-rose-500/20"
            )}
          />
          {fieldErrors.email && (
            <p id="email-error" className="text-xs text-rose-600">
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label
            htmlFor="password"
            className="text-sm font-medium text-[#0F172A]"
          >
            Password
          </Label>
          <div className="relative">
            <Input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                clearFieldError("password");
              }}
              placeholder="At least 8 characters"
              autoComplete="new-password"
              disabled={isBusy}
              minLength={8}
              maxLength={MAX_PASSWORD_LENGTH}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={
                fieldErrors.password ? "password-error" : undefined
              }
              className={cn(
                INPUT_CLASS,
                "pr-10",
                fieldErrors.password &&
                  "border-rose-500 focus-visible:border-rose-500 focus-visible:ring-rose-500/20"
              )}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              disabled={isBusy}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400 transition-colors hover:text-[#0F172A] disabled:opacity-50"
            >
              {showPassword ? <EyeSlash size={18} /> : <Eye size={18} />}
            </button>
          </div>

          {strength && (
            <div className="flex items-center gap-2 pt-0.5">
              <div className="flex flex-1 gap-1" aria-hidden="true">
                {[1, 2, 3, 4].map((segment) => (
                  <div
                    key={segment}
                    className={cn(
                      "h-1 flex-1 rounded-full transition-colors",
                      segment <= strength.score
                        ? strength.color
                        : "bg-slate-200"
                    )}
                  />
                ))}
              </div>
              <span className="text-[11px] font-medium text-slate-500">
                {strength.label}
              </span>
            </div>
          )}

          {fieldErrors.password && (
            <p id="password-error" className="text-xs text-rose-600">
              {fieldErrors.password}
            </p>
          )}
        </div>

        {error && <AuthError message={error} />}

        <div className="space-y-1.5">
          <div className="flex min-h-[65px] justify-center">
            <Turnstile
              key={captchaKey}
              siteKey={siteKey}
              onToken={(nextToken) => {
                setToken(nextToken);
                clearFieldError("captcha");
              }}
              onError={() =>
                setError(
                  "Captcha failed to load. Refresh the page and try again."
                )
              }
            />
          </div>
          {fieldErrors.captcha && (
            <p className="text-center text-xs text-rose-600">
              {fieldErrors.captcha}
            </p>
          )}
        </div>

        <Button type="submit" className={PRIMARY_BUTTON_CLASS} disabled={isBusy}>
          {pending === "email" && (
            <CircleNotch size={16} className="mr-2 animate-spin" />
          )}
          {pending === "email" ? "Creating account…" : "Create account"}
        </Button>

        <p className="flex items-center justify-center gap-1.5 pt-0.5 text-xs text-slate-500">
          <EnvelopeSimple size={14} weight="regular" className="shrink-0" />
          Email sign-ups require verification before ordering.
        </p>
      </form>
    </div>
  );
}
