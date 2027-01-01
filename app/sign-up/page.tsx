import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignUpForm } from "@/components/auth/sign-up-form";

export const metadata: Metadata = {
  title: "Create account — AllOTP",
};

export default function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Cache Components: searchParams is a request-time API, so the subtree that
  // reads it must sit behind a Suspense boundary (streamed, not prerendered).
  return (
    <Suspense fallback={null}>
      <SignUpContent searchParams={searchParams} />
    </Suspense>
  );
}

async function SignUpContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;

  // Google OAuth failures bounce back here with ?error=google_oauth — show a
  // friendly message instead of the raw code.
  const rawError = typeof params.error === "string" ? params.error : null;
  const initialError =
    rawError === "google_oauth"
      ? "Google sign-up could not be completed. Please try again or use email."
      : rawError;

  return (
    <AuthShell
      title="Create your account"
      description="Top up your wallet in naira and buy OTP numbers or SMM services."
      footer={
        <>
          Already have an account?{" "}
          <a href="/sign-in" className="underline hover:text-foreground">
            Sign in
          </a>
        </>
      }
    >
      <SignUpForm
        siteKey={process.env.TURNSTILE_SITE_KEY ?? ""}
        googleCallbackURL="/account"
        initialError={initialError}
        googleEnabled={Boolean(
          process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
        )}
      />
    </AuthShell>
  );
}
