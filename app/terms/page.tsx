export const metadata = {
  title: "Terms of Service — AllOTP",
};

export default function TermsPage() {
  return (
    <main className="max-w-3xl mx-auto px-6 py-12">
      <h1 className="text-2xl font-bold mb-6">Terms of Service</h1>
      <p className="mb-4">
        Welcome to AllOTP (&quot;we&quot;, &quot;us&quot;, &quot;our&quot;), a prepaid-wallet marketplace for
        Nigerian customers buying temporary SMS/OTP verification numbers and
        social media growth (SMM) services.
      </p>
      <p className="mb-4">
        These terms govern your use of the AllOTP website, wallet, and Overwatch
        admin console. By creating an account you agree to these terms.
      </p>
      <h2 className="text-lg font-bold mt-6 mb-2">1. Wallet &amp; Payments</h2>
      <ul className="list-disc pl-6 mb-4 space-y-2">
        <li>
          All money is stored in Naira. Balances are non-withdrawable.
        </li>
        <li>
          Deposits are made via Bachs (NGN bank transfer or Pay with OPay
          only). We absorb the 1.5% processing fee; minimum deposit is ₦1,000.
        </li>
        <li>
          Wallet refunds go strictly to the non-withdrawable wallet, never back
          to card or bank.
        </li>
      </ul>
      <h2 className="text-lg font-bold mt-6 mb-2">2. Services</h2>
      <ul className="list-disc pl-6 mb-4 space-y-2">
        <li>
          OTP numbers and SMM services are sold under anonymized tier labels
          (e.g. &quot;Option A — Standard&quot;). Provider names are never shown to
          customers.
        </li>
        <li>
          Third-party platforms may reject or ban accounts created with
          temporary numbers. We are not liable for such bans.
        </li>
      </ul>
      <h2 className="text-lg font-bold mt-6 mb-2">3. Overwatch Admin</h2>
      <p className="mb-4">
        Overwatch is role-restricted (support / finance / owner) and requires
        mandatory two-factor authentication on every page and API route.
      </p>
      <h2 className="text-lg font-bold mt-6 mb-2">4. Acceptable Use</h2>
      <p className="mb-4">
        See our <a href="/acceptable-use">Acceptable Use Policy</a> for prohibited
        activities and geo-restrictions.
      </p>
      <a
        href="/"
        className="mt-8 inline-block text-sm text-muted-foreground hover:underline"
      >
        ← Back to home
      </a>
    </main>
  );
}
