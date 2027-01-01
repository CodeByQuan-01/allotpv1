"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CircleNotch,
  Eye,
  EyeSlash,
  WarningCircle,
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

type SignInFormProps = {
  siteKey: string;
  /** Relative destination after sign-in. Defaults to "/dashboard". */
  callbackURL?: string;
  /** Optional error forwarded from server page searchParams on OAuth redirect. */
  initialError?: string | null;
  /**
   * Whether Google OAuth is configured server-side (both GOOGLE_CLIENT_ID and
   * GOOGLE_CLIENT_SECRET set — mirrors lib/auth.ts). The button is hidden when
   * false so we never offer a sign-in option the backend will reject.
   */
  googleEnabled?: boolean;
};

type FieldErrors = {
  email?: string;
  password?: string;
  captcha?: string;
};

type ResendRecord = {
  count: number;
  cooldownUntil: number;
  savedAt: number;
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PASSWORD_LENGTH = 128;

// UX cooldown ladder: 60s -> 2m -> 5m -> locked (4 sends total).
// Enforce true rate limits on the server (Better Auth rateLimit / captcha).
const RESEND_COOLDOWNS_SEC = [60, 120, 300] as const;
const MAX_RESENDS = RESEND_COOLDOWNS_SEC.length + 1;
const STORAGE_KEY = "allotp_signin_verify_resends";
const STORAGE_TTL_MS = 30 * 60 * 1000;

const INPUT_CLASS =
  "h-10 rounded-lg border-slate-200 bg-white text-[#0F172A] placeholder:text-slate-400 focus-visible:border-[#2563EB] focus-visible:ring-[#2563EB]/20";
const PRIMARY_BUTTON_CLASS =
  "h-10 w-full rounded-lg bg-[#2563EB] font-medium text-white shadow-none hover:bg-[#1d4ed8] disabled:opacity-60";

function getSafeCallbackPath(path?: string, fallback = "/"): string {
  if (
    !path ||
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    /[\r\n]/.test(path)
  ) {
    return fallback;
  }
  return path;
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

function readResendMap(): Record<string, ResendRecord> {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const now = Date.now();
    const cleaned: Record<string, ResendRecord> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (!value || typeof value !== "object") continue;
      const rec = value as Partial<ResendRecord>;
      if (
        typeof rec.count === "number" &&
        Number.isInteger(rec.count) &&
        typeof rec.cooldownUntil === "number" &&
        typeof rec.savedAt === "number" &&
        now - rec.savedAt <= STORAGE_TTL_MS
      ) {
        cleaned[key] = {
          count: Math.min(Math.max(rec.count, 0), MAX_RESENDS),
          cooldownUntil: rec.cooldownUntil,
          savedAt: rec.savedAt,
        };
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

function readResendState(targetEmail: string): ResendRecord {
  const map = readResendMap();
  return map[targetEmail] ?? { count: 0, cooldownUntil: 0, savedAt: Date.now() };
}

function writeResendState(targetEmail: string, record: ResendRecord): void {
  try {
    const map = readResendMap();
    map[targetEmail] = record;
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private-mode restrictions.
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

export function SignInForm({
  siteKey,
  callbackURL,
  initialError = null,
  googleEnabled = false,
}: SignInFormProps) {
  const router = useRouter();
  const safeCallbackURL = getSafeCallbackPath(callbackURL, "/dashboard");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [token, setToken] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);

  const [error, setError] = useState<string | null>(initialError);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pending, setPending] = useState<"email" | "google" | null>(null);

  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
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
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const shouldFocusPasswordRef = useRef(false);

  const isBusy = pending !== null;
  const maxResendsReached = resendCount >= MAX_RESENDS;

  // Drift-free epoch countdown ticker for both inline unverified and MailReveal states.
  useEffect(() => {
    if ((!sentEmail && !unverifiedEmail) || cooldownUntil <= 0) {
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
  }, [sentEmail, unverifiedEmail, cooldownUntil]);

  // Focus password input when returning from the MailReveal screen.
  useEffect(() => {
    if (!sentEmail && shouldFocusPasswordRef.current) {
      shouldFocusPasswordRef.current = false;
      passwordInputRef.current?.focus();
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

  function resetUnverifiedState() {
    setUnverifiedEmail(null);
    setResendCount(0);
    setCooldownUntil(0);
    setRemainingSec(0);
    setResendState("idle");
    setResendError(null);
  }

  function handleBackToSignIn() {
    setSentEmail(null);
    setUnverifiedEmail(null);
    setResendState("idle");
    setResendError(null);
    setError(null);
    setFieldErrors({});
    setPassword("");
    setShowPassword(false);
    resetCaptcha();
    shouldFocusPasswordRef.current = true;
  }

  async function handleGoogleSignIn() {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setError(null);
    setFieldErrors({});
    resetUnverifiedState();
    setPending("google");

    const errorCallbackURL =
      safeCallbackURL !== "/"
        ? `/sign-in?error=google_oauth&callbackURL=${encodeURIComponent(safeCallbackURL)}`
        : "/sign-in?error=google_oauth";

    try {
      const { error: err } = await authClient.signIn.social({
        provider: "google",
        callbackURL: safeCallbackURL,
        errorCallbackURL,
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
    resetUnverifiedState();

    const normalizedEmail = email.trim().toLowerCase();
    const nextErrors: FieldErrors = {};

    if (!EMAIL_REGEX.test(normalizedEmail)) {
      nextErrors.email = "Enter a valid email address.";
    }
    if (!password) {
      nextErrors.password = "Please enter your password.";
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
      const { error: err } = await authClient.signIn.email({
        email: normalizedEmail,
        password,
        callbackURL: safeCallbackURL,
        fetchOptions: {
          headers: { "x-captcha-response": token! },
        },
      });

      if (err) {
        if (err.code === "EMAIL_NOT_VERIFIED") {
          const saved = readResendState(normalizedEmail);
          setEmail(normalizedEmail);
          setUnverifiedEmail(normalizedEmail);
          setResendCount(saved.count);
          setCooldownUntil(saved.cooldownUntil);
          setRemainingSec(getSecondsRemaining(saved.cooldownUntil));
          setError(null);
        } else {
          setError(getAuthErrorMessage(err));
        }
        // Turnstile tokens are single-use — remount after any failure.
        resetCaptcha();
        submittingRef.current = false;
        setPending(null);
        return;
      }

      // Keep button disabled/spinning while Next.js completes navigation.
      router.push(safeCallbackURL);
      router.refresh();
    } catch {
      setError("Network error. Please check your connection and try again.");
      resetCaptcha();
      submittingRef.current = false;
      setPending(null);
    }
  }

  async function handleResendVerification() {
    const targetEmail = sentEmail ?? unverifiedEmail;
    if (
      !targetEmail ||
      resendingRef.current ||
      resendCount >= MAX_RESENDS ||
      getSecondsRemaining(cooldownUntil) > 0
    ) {
      return;
    }

    resendingRef.current = true;
    setResendError(null);
    setResendState("sending");

    try {
      const { error: err } = await authClient.sendVerificationEmail({
        email: targetEmail,
        callbackURL: `${window.location.origin}/verify-email?verified=1`,
      });

      if (err) {
        setResendError(getAuthErrorMessage(err));
        setResendState("idle");
        // If server responds with 429 Too Many Requests, pause clicks for 60s.
        if (err.status === 429) {
          const pauseUntil = Date.now() + 60_000;
          setCooldownUntil(pauseUntil);
          setRemainingSec(60);
          writeResendState(targetEmail, {
            count: resendCount,
            cooldownUntil: pauseUntil,
            savedAt: Date.now(),
          });
        }
        return;
      }

      const nextCount = resendCount + 1;
      const nextCooldownSec =
        RESEND_COOLDOWNS_SEC[
          Math.min(nextCount - 1, RESEND_COOLDOWNS_SEC.length - 1)
        ];
      const nextCooldownUntil =
        nextCount >= MAX_RESENDS ? 0 : Date.now() + nextCooldownSec * 1000;

      setResendCount(nextCount);
      setCooldownUntil(nextCooldownUntil);
      setRemainingSec(getSecondsRemaining(nextCooldownUntil));
      setResendState("sent");
      setSentEmail(targetEmail);
      setUnverifiedEmail(null);
      setPassword("");
      setShowPassword(false);

      writeResendState(targetEmail, {
        count: nextCount,
        cooldownUntil: nextCooldownUntil,
        savedAt: Date.now(),
      });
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
            {resendCount === 1
              ? "Verification link sent. Check your inbox."
              : "A fresh verification link has been sent."}
          </p>
        )}

        <div className="space-y-3 pt-0.5">
          <Button
            type="button"
            variant="outline"
            onClick={handleBackToSignIn}
            className="h-10 w-full gap-2 rounded-lg border-slate-200 bg-white font-medium text-[#0F172A] shadow-none hover:bg-slate-50"
          >
            <ArrowLeft size={15} weight="bold" />
            Back to sign in
          </Button>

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
                  onClick={handleResendVerification}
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
            onClick={handleGoogleSignIn}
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
              or sign in with email
            </span>
            <div className="w-full border-t border-slate-200" />
          </div>
        </>
      )}

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="email" className="text-sm font-medium text-[#0F172A]">
            Email
          </Label>
          <Input
            id="email"
            name="email"
            type="email"
            value={email}
            onChange={(e) => {
              const nextValue = e.target.value;
              setEmail(nextValue);
              clearFieldError("email");
              if (
                unverifiedEmail &&
                nextValue.trim().toLowerCase() !== unverifiedEmail
              ) {
                resetUnverifiedState();
              }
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
          <div className="flex items-center justify-between">
            <Label
              htmlFor="password"
              className="text-sm font-medium text-[#0F172A]"
            >
              Password
            </Label>
            <Link
              href="/forgot-password"
              className="text-xs font-medium text-[#2563EB] hover:underline focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Input
              ref={passwordInputRef}
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                clearFieldError("password");
              }}
              placeholder="Your password"
              autoComplete="current-password"
              maxLength={MAX_PASSWORD_LENGTH}
              disabled={isBusy}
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
          {fieldErrors.password && (
            <p id="password-error" className="text-xs text-rose-600">
              {fieldErrors.password}
            </p>
          )}
        </div>

        {error && <AuthError message={error} />}

        {unverifiedEmail && (
          <div
            role="status"
            aria-live="polite"
            className="space-y-3 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] p-3.5 text-xs"
          >
            <div className="flex items-start gap-2.5 text-left">
              <WarningCircle
                size={16}
                weight="fill"
                className="mt-0.5 shrink-0 text-[#2563EB]"
              />
              <p className="leading-relaxed text-[#0F172A]">
                <span className="font-medium break-all">{unverifiedEmail}</span>{" "}
                isn&apos;t verified yet. Verify your email to unlock deposits
                and orders.
              </p>
            </div>

            {resendError && (
              <p className="text-xs font-medium text-rose-600">{resendError}</p>
            )}

            {maxResendsReached ? (
              <p className="text-center text-xs text-slate-600">
                Maximum resends reached. Check your spam folder or try again
                later.
              </p>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResendVerification}
                disabled={resendState === "sending" || remainingSec > 0}
                className="h-9 w-full rounded-lg border-[#BFDBFE] bg-white font-medium text-[#1D4ED8] shadow-none hover:bg-[#DBEAFE] disabled:opacity-60"
              >
                {resendState === "sending" && (
                  <CircleNotch size={14} className="mr-2 animate-spin" />
                )}
                {resendState === "sending"
                  ? "Sending…"
                  : remainingSec > 0
                    ? `Resend in ${formatCountdown(remainingSec)}`
                    : "Resend verification email"}
              </Button>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex min-h-[65px] justify-center">
            <Turnstile
              key={captchaKey}
              siteKey={siteKey}
              onToken={(nextToken) => {
                setToken(nextToken);
                clearFieldError("captcha");
              }}
              onError={() => {
                setToken(null);
                setError(
                  "Captcha failed to load. Refresh the page and try again."
                );
              }}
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
          {pending === "email" ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </div>
  );
}
