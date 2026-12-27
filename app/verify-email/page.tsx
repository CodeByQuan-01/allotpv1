import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { VerifyEmail } from "@/components/auth/verify-email";

export const metadata: Metadata = {
  title: "Verify email — AllOTP",
};

export default function VerifyEmailPage() {
  return (
    <AuthShell
      title="Email verification"
      description="Confirming your email address…"
      footer={
        <>
          Need help? <a href="/sign-in" className="underline hover:text-foreground">Back to sign in</a>
        </>
      }
    >
      <Suspense fallback={<p className="text-center text-xs text-muted-foreground">Loading…</p>}>
        <VerifyEmail />
      </Suspense>
    </AuthShell>
  );
}