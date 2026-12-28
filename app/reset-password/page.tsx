import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
// SSR-safe icon entry (the main entry uses createContext → client-only)
import { XCircle } from "@phosphor-icons/react/dist/ssr";
import { AuthShell } from "@/components/auth/auth-shell";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

export const metadata: Metadata = {
  title: "Reset password — AllOTP",
};

export default function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Cache Components: searchParams is a request-time API — read it behind
  // Suspense. The reset email links to Better Auth's API route, which
  // redirects here with ?token=<token> (or ?error=<code> when invalid).
  return (
    <Suspense fallback={null}>
      <ResetPasswordContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ResetPasswordContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : undefined;
  const error = typeof params.error === "string" ? params.error : undefined;

  if (!token) {
    return (
      <AuthShell
        title="Reset link invalid"
        description="This password reset link is missing its token."
      >
        <InvalidResetState
          message={
            error
              ? "That reset link is invalid or has expired. Please request a new one."
              : "Open the link from your password reset email, or request a new one below."
          }
        />
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Choose a new password"
      description="Set a new password for your AllOTP account."
    >
      <ResetPasswordForm token={token} />
    </AuthShell>
  );
}

function InvalidResetState({ message }: { message: string }) {
  return (
    <div className="space-y-4 text-center">
      <XCircle size={40} weight="duotone" className="mx-auto text-destructive" />
      <p className="text-xs text-muted-foreground">{message}</p>
      <Link
        href="/forgot-password"
        className="text-xs underline hover:text-foreground"
      >
        Request a new reset link
      </Link>
    </div>
  );
}