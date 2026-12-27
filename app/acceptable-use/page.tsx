export const metadata = {
  title: "Acceptable Use Policy — AllOTP",
};

export default function AcceptableUsePage() {
  return (
    <main className="max-w-3xl mx-auto px-6 py-12">
      <h1 className="text-2xl font-bold mb-6">Acceptable Use Policy</h1>
      <p className="mb-4">
        These rules apply to all AllOTP customers. Violations may result in
        account suspension and forfeiture of wallet balance (non-withdrawable).
      </p>
      <h2 className="text-lg font-bold mt-6 mb-2">Prohibited Activities</h2>
      <ul className="list-disc pl-6 mb-4 space-y-2">
        <li>Using temporary numbers to evade platform bans or verification limits.</li>
        <li>Fraud, money laundering, or use of stolen payment credentials.</li>
        <li>Automated abuse of OTP providers (circuit-breaker evasion, cancel_all automation, etc.).</li>
        <li>Selling or reselling AllOTP numbers or SMM services without authorization.</li>
      </ul>
      <h2 className="text-lg font-bold mt-6 mb-2">Geo-Restrictions</h2>
      <p className="mb-4">
        Per SMSPool Article 11 and sanctions compliance, AllOTP blocks users in
        Iran (IR), North Korea (KP), and Myanmar (MM) via Cloudflare country
        headers.
      </p>
      <h2 className="text-lg font-bold mt-6 mb-2">Wallet Rules</h2>
      <ul className="list-disc pl-6 mb-4 space-y-2">
        <li>Wallets are non-withdrawable.</li>
        <li>Refunds go only to the non-withdrawable wallet.</li>
        <li>Chargebacks or disputed deposits may result in account closure.</li>
      </ul>
      <a
        href="/terms"
        className="mt-8 inline-block text-sm text-muted-foreground hover:underline"
      >
        ← Back to Terms
      </a>
    </main>
  );
}
