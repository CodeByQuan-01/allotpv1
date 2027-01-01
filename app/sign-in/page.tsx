import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignInForm } from "@/components/auth/sign-in-form";

export const metadata: Metadata = {
  title: "Sign in — AllOTP",
};

export default function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Cache Components: searchParams is a request-time API, so the subtree that
  // reads it must sit behind a Suspense boundary (streamed, not prerendered).
  return (
    <Suspense fallback={null}>
      <SignInContent searchParams={searchParams} />
    </Suspense>
  );
}

async function SignInContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawCallback = params.callbackURL;
  const callbackURL =
    typeof rawCallback === "string" && rawCallback.startsWith("/")
      ? rawCallback
      : undefined;

  // Google OAuth failures bounce back here with ?error=google_oauth — show a
  // friendly message instead of the raw code.
  const rawError = typeof params.error === "string" ? params.error : null;
  const initialError =
    rawError === "google_oauth"
      ? "Google sign-in could not be completed. Please try again or use email."
      : rawError;

  return (
    <AuthShell
      title="Welcome back"
      description="Sign in to check your balance and orders."
      footer={
        <>
          New to AllOTP?{" "}
          <a href="/sign-up" className="underline hover:text-foreground">
            Create an account
          </a>
        </>
      }
    >
      <SignInForm
        siteKey={process.env.TURNSTILE_SITE_KEY ?? ""}
        callbackURL={callbackURL}
        initialError={initialError}
        googleEnabled={Boolean(
          process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
        )}
      />
    </AuthShell>
  );
}