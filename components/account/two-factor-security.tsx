"use client";

import { useState, type FormEvent } from "react";
import {
  CheckCircle,
  Copy,
  Fingerprint,
  LockKey,
  ShieldCheck,
  SignOut,
  WarningCircle,
} from "@phosphor-icons/react";
import { createAuthClient } from "better-auth/client";
import { twoFactorClient } from "better-auth/client/plugins";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getAuthErrorMessage } from "@/lib/auth-errors";

/**
 * Dedicated Better Auth client with the two-factor client plugin registered so
 * `twoFactor.*` is fully typed. The shared `lib/auth-client.ts` is intentionally
 * left untouched (it is backend-owned); this client is cookie-session based, so
 * it authenticates as the same signed-in user.
 */
const twoFactorAuthClient = createAuthClient({
  plugins: [twoFactorClient()],
});

type SetupData = { totpURI: string; backupCodes: string[] };

/** Parse the `secret` query param out of an otpauth:// URI for manual entry. */
function secretFromTotpURI(uri: string): string | null {
  try {
    const url = new URL(uri);
    return url.searchParams.get("secret");
  } catch {
    return null;
  }
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable — the value is shown as selectable text */
    }
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={copy}
      className="h-8 shrink-0 gap-1.5 rounded-lg border-slate-200 bg-white px-2.5 text-xs font-medium text-[#0F172A] shadow-none hover:bg-slate-50"
    >
      {copied ? (
        <CheckCircle size={13} weight="bold" aria-hidden="true" />
      ) : (
        <Copy size={13} weight="regular" aria-hidden="true" />
      )}
      {copied ? "Copied" : label}
    </Button>
  );
}

/**
 * Staff-only two-factor authentication enrollment. Overwatch access requires
 * 2FA, but the Overwatch gate itself blocks users without it — so enrollment
 * lives here (account settings), visible only to staff roles. Customers never
 * see this section, and the API rejects 2FA management for role="user" anyway.
 *
 * No QR library is available (and none may be added), so the TOTP setup is
 * presented as a copyable secret + otpauth:// URI for manual entry into an
 * authenticator app, alongside one-time backup/recovery codes.
 */
export function TwoFactorSecurity({
  initiallyEnabled,
}: {
  initiallyEnabled: boolean;
}) {
  const [enabled, setEnabled] = useState(initiallyEnabled);
  const [setup, setSetup] = useState<SetupData | null>(null);
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [regenerated, setRegenerated] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<
    "enable" | "verify" | "regenerate" | "disable" | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const busyLabel =
    busy === "enable"
      ? "Preparing your authenticator…"
      : busy === "verify"
        ? "Verifying code…"
        : busy === "regenerate"
          ? "Regenerating codes…"
          : busy === "disable"
            ? "Turning off 2FA…"
            : "Working…";

  function resetFields() {
    setPassword("");
    setTotpCode("");
    setRegenerated(null);
  }

  async function handleEnable(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    if (!password) {
      setError("Enter your account password to continue.");
      return;
    }
    setBusy("enable");
    try {
      const { data, error: err } =
        await twoFactorAuthClient.twoFactor.enable({ password });
      if (err) {
        setError(getAuthErrorMessage(err));
        return;
      }
      if (data?.method === "totp") {
        setSetup({
          totpURI: data.totpURI,
          backupCodes: data.backupCodes ?? [],
        });
        setNotice(
          "Save your setup key and backup codes, then enter a code from your authenticator app to finish.",
        );
      } else {
        // OTP method (or no TOTP step returned): 2FA is active immediately.
        setEnabled(true);
        setSetup(null);
        setNotice("Two-factor authentication is now enabled.");
      }
      setPassword("");
    } finally {
      setBusy(null);
    }
  }

  async function handleVerify(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    const code = totpCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setBusy("verify");
    try {
      const { error: err } = await twoFactorAuthClient.twoFactor.verifyTotp({
        code,
      });
      if (err) {
        setError(getAuthErrorMessage(err));
        return;
      }
      setEnabled(true);
      setSetup(null);
      setTotpCode("");
      setNotice("Two-factor authentication is enabled. Welcome to Overwatch.");
    } finally {
      setBusy(null);
    }
  }

  async function handleRegenerate() {
    if (busy || !password) {
      if (!password) setError("Enter your password to regenerate codes.");
      return;
    }
    setError(null);
    setBusy("regenerate");
    try {
      const { data, error: err } =
        await twoFactorAuthClient.twoFactor.generateBackupCodes({ password });
      if (err) {
        setError(getAuthErrorMessage(err));
        return;
      }
      setRegenerated(data?.backupCodes ?? []);
      setNotice("New backup codes generated. The old codes no longer work.");
      setPassword("");
    } finally {
      setBusy(null);
    }
  }

  async function handleDisable() {
    if (busy || !password) {
      if (!password) setError("Enter your password to turn off 2FA.");
      return;
    }
    setError(null);
    setBusy("disable");
    try {
      const { error: err } = await twoFactorAuthClient.twoFactor.disable({
        password,
      });
      if (err) {
        setError(getAuthErrorMessage(err));
        return;
      }
      setEnabled(false);
      setSetup(null);
      setNotice("Two-factor authentication is turned off.");
      setPassword("");
    } finally {
      setBusy(null);
    }
  }

  const secret = setup ? secretFromTotpURI(setup.totpURI) : null;
  const shownCodes = regenerated ?? setup?.backupCodes ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2.5">
        <span
          className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#2563EB]"
          aria-hidden="true"
        >
          <ShieldCheck size={17} weight="duotone" />
        </span>
        <div>
          <h3 className="text-sm font-semibold tracking-tight text-foreground">
            Two-factor authentication
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {enabled
              ? "2FA is on for this account. Overwatch staff access requires it."
              : "Overwatch (the admin console) requires 2FA. Set it up with any authenticator app."}
          </p>
        </div>
        {enabled && (
          <span className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
            <CheckCircle size={12} weight="bold" aria-hidden="true" />
            Enabled
          </span>
        )}
      </div>

      <p aria-live="polite" role="status" className="sr-only">
        {notice ?? ""}
      </p>

      {error && (
        <p role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
          <WarningCircle size={14} weight="fill" aria-hidden="true" />
          {error}
        </p>
      )}
      {notice && !error && (
        <p className="text-xs font-medium text-emerald-700">{notice}</p>
      )}

      {/* Not yet enabled: enable → setup → verify */}
      {!enabled && !setup && (
        <form onSubmit={handleEnable} className="space-y-3" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="2fa-password" className="text-xs">
              Account password
            </Label>
            <Input
              id="2fa-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={!!error}
              className="h-10 rounded-lg border-slate-200 bg-white text-sm"
            />
          </div>
          <Button
            type="submit"
            disabled={busy !== null}
            className="h-10 w-full gap-2 rounded-lg bg-[#2563EB] text-sm font-medium text-white hover:bg-[#1d4ed8] disabled:opacity-60"
          >
            <Fingerprint size={15} weight="regular" aria-hidden="true" />
            {busy === "enable" ? busyLabel : "Set up two-factor authentication"}
          </Button>
        </form>
      )}

      {/* Setup step: show secret + backup codes, verify TOTP */}
      {!enabled && setup && (
        <div className="space-y-4">
          <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3">
            <p className="text-xs font-medium text-foreground">
              1. Add this key to your authenticator app
            </p>
            {secret && (
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-white px-2.5 py-1.5 font-mono text-xs tracking-wider select-all">
                  {secret}
                </code>
                <CopyButton value={secret} label="Copy key" />
              </div>
            )}
            <details className="text-xs">
              <summary className="cursor-pointer text-muted-foreground select-none">
                Or copy the full otpauth:// link
              </summary>
              <div className="mt-2 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-white px-2.5 py-1.5 font-mono text-[11px] select-all">
                  {setup.totpURI}
                </code>
                <CopyButton value={setup.totpURI} label="Copy URI" />
              </div>
            </details>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              In Google Authenticator, Authy, 1Password or Bitwarden choose
              &ldquo;Enter a setup key&rdquo; and paste the key above.
            </p>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3">
            <p className="text-xs font-medium text-foreground">
              2. Save these backup codes (one-time use)
            </p>
            {shownCodes.length > 0 ? (
              <div className="flex items-start gap-2">
                <ul className="grid min-w-0 flex-1 grid-cols-2 gap-1 font-mono text-[11px] tabular-nums select-all">
                  {shownCodes.map((code, i) => (
                    <li key={`${code}-${i}`} className="truncate">
                      {code}
                    </li>
                  ))}
                </ul>
                <CopyButton
                  value={shownCodes.join("\n")}
                  label="Copy all"
                />
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                No backup codes were returned — you can regenerate them after
                enabling.
              </p>
            )}
          </div>

          <form onSubmit={handleVerify} className="space-y-3" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="2fa-totp" className="text-xs">
                3. Enter the 6-digit code to activate
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id="2fa-totp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]*"
                  maxLength={6}
                  placeholder="000000"
                  value={totpCode}
                  onChange={(e) =>
                    setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  aria-invalid={!!error}
                  className="h-10 rounded-lg border-slate-200 bg-white font-mono text-sm tracking-[0.3em] tabular-nums"
                />
                <Button
                  type="submit"
                  disabled={busy !== null}
                  className="h-10 shrink-0 rounded-lg bg-[#2563EB] px-4 text-sm font-medium text-white hover:bg-[#1d4ed8] disabled:opacity-60"
                >
                  {busy === "verify" ? "Verifying…" : "Activate"}
                </Button>
              </div>
            </div>
          </form>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSetup(null);
              resetFields();
              setNotice(null);
              setError(null);
            }}
            className="h-8 w-full text-xs text-muted-foreground"
          >
            Cancel setup
          </Button>
        </div>
      )}

      {/* Enabled: manage (regenerate / disable) */}
      {enabled && (
        <div className="space-y-3">
          {shownCodes.length > 0 && regenerated && (
            <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3">
              <p className="text-xs font-medium text-foreground">
                New backup codes
              </p>
              <div className="flex items-start gap-2">
                <ul className="grid min-w-0 flex-1 grid-cols-2 gap-1 font-mono text-[11px] tabular-nums select-all">
                  {regenerated.map((code, i) => (
                    <li key={`${code}-${i}`} className="truncate">
                      {code}
                    </li>
                  ))}
                </ul>
                <CopyButton value={regenerated.join("\n")} label="Copy all" />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="2fa-manage-password" className="text-xs">
              Password (to regenerate or disable)
            </Label>
            <Input
              id="2fa-manage-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-10 rounded-lg border-slate-200 bg-white text-sm"
            />
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              disabled={busy !== null}
              onClick={handleRegenerate}
              className="h-9 flex-1 gap-1.5 rounded-lg border-slate-200 bg-white text-xs font-medium text-[#0F172A] shadow-none hover:bg-slate-50 disabled:opacity-60"
            >
              <LockKey size={14} weight="regular" aria-hidden="true" />
              {busy === "regenerate" ? "Regenerating…" : "Regenerate backup codes"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy !== null}
              onClick={handleDisable}
              className="h-9 flex-1 gap-1.5 rounded-lg border-rose-200 bg-white text-xs font-medium text-rose-600 shadow-none hover:bg-rose-50 disabled:opacity-60"
            >
              <SignOut size={14} weight="regular" aria-hidden="true" />
              {busy === "disable" ? "Turning off…" : "Turn off 2FA"}
            </Button>
          </div>
        </div>
      )}

      {busy && (
        <p className="text-center text-[11px] text-muted-foreground" role="status">
          {busyLabel}
        </p>
      )}
    </div>
  );
}