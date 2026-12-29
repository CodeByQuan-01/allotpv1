import type { Metadata } from "next";
import { AppShell } from "@/components/dashboard/app-shell";
import { DepositForm } from "@/components/deposit/deposit-form";

export const metadata: Metadata = {
  title: "Deposit — AllOTP",
  description:
    "Add money to your AllOTP wallet with a bank transfer or OPay. Minimum ₦1,000.",
};

/**
 * Deposit screen. Deliberately NOT session-guarded: signed-out visitors can
 * explore the form, and the form itself bounces 401s to
 * /sign-in?callbackURL=/deposit per the API contract.
 */
export default function DepositPage() {
  return (
    <AppShell maxWidthClass="max-w-xl">
      <div className="space-y-6">
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Add money to your wallet
          </h1>
          <p className="text-sm text-muted-foreground">
            Top up with a bank transfer or OPay. Your wallet is credited
            automatically once your payment confirms.
          </p>
        </header>

        <div className="rounded-2xl border border-border bg-card p-5 md:p-6">
          <DepositForm />
        </div>
      </div>
    </AppShell>
  );
}