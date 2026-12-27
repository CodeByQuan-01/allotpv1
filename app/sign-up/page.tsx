import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignUpForm } from "@/components/auth/sign-up-form";

export const metadata: Metadata = {
  title: "Create account — AllOTP",
};

export default function SignUpPage() {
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
      <SignUpForm siteKey={process.env.TURNSTILE_SITE_KEY ?? ""} />
    </AuthShell>
  );
}