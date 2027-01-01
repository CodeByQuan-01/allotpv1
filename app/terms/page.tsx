import Link from "next/link";

export const metadata = {
  title: "Terms of Service — AllOTP",
  description:
    "Terms governing the use of AllOTP's prepaid Naira wallet, temporary SMS/OTP verification numbers, and social media growth services.",
};

const linkClass =
  "font-medium text-primary underline underline-offset-4 hover:text-primary/80";

export default function TermsPage() {
  return (
    <main className="max-w-3xl mx-auto px-6 py-12">
      <header className="mb-8">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          ← Back to AllOTP
        </Link>
        <h1 className="mt-6 text-3xl font-bold tracking-tight">
          Terms of Service
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Last updated: 29 December 2026
        </p>
      </header>

      <p className="leading-relaxed text-muted-foreground mb-4">
        Welcome to AllOTP (&quot;AllOTP&quot;, &quot;we&quot;, &quot;us&quot;,
        &quot;our&quot;). These Terms of Service (&quot;Terms&quot;) govern your
        access to and use of the AllOTP website, prepaid wallet, and services.
        By creating an account, funding your wallet, or placing an order, you
        agree to these Terms and to our{" "}
        <Link href="/acceptable-use" className={linkClass}>
          Acceptable Use Policy
        </Link>
        . If you do not agree, please do not use AllOTP.
      </p>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">1. About AllOTP</h2>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            AllOTP is a prepaid-wallet marketplace for Nigerian customers. You
            load a Naira wallet and use it to buy temporary SMS/OTP verification
            numbers (&quot;OTP numbers&quot;) and social media growth
            (&quot;SMM&quot;) services.
          </li>
          <li>
            All amounts on AllOTP are quoted, charged, held, and refunded in
            Nigerian Naira (₦). Prices shown in ₦ include applicable fees
            unless a different breakdown is shown at checkout.
          </li>
          <li>
            AllOTP is a technology platform. OTP numbers and SMM services are
            fulfilled through third-party infrastructure partners and upstream
            providers that we do not control.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          2. Eligibility and your account
        </h2>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            You must be at least 18 years old (or have the legal capacity to
            enter into a binding contract) and must not be accessing AllOTP from
            a restricted location listed in our{" "}
            <Link href="/acceptable-use" className={linkClass}>
              Acceptable Use Policy
            </Link>
            .
          </li>
          <li>
            You agree to provide accurate, current, and complete information
            when registering and to keep it up to date.
          </li>
          <li>
            You may maintain one account per person or business. You must not
            open multiple accounts to bypass limits, restrictions, or
            enforcement action.
          </li>
          <li>
            You are responsible for safeguarding your login credentials and any
            two-factor authentication methods. You are responsible for all
            activity that occurs under your account. Notify support immediately
            if you believe your account has been compromised.
          </li>
          <li>
            You must verify your email address before you can make deposits or
            place orders.
          </li>
          <li>
            We may suspend, restrict, or close any account for violations of
            these Terms or the Acceptable Use Policy, suspected fraud,
            chargebacks, abuse, or legal, compliance, or security reasons.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          3. Wallet and payments
        </h2>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            <strong className="text-foreground">Non-withdrawable wallet.</strong>{" "}
            Your AllOTP wallet is a prepaid balance that can only be spent on
            AllOTP services. Balances are non-withdrawable: you cannot cash out,
            transfer out, or have your wallet balance paid to a bank account or
            card.
          </li>
          <li>
            <strong className="text-foreground">Deposit methods.</strong>{" "}
            Deposits are processed by Bachs. The only accepted methods are NGN
            bank transfer or Pay with OPay. Card payments are not supported.
          </li>
          <li>
            <strong className="text-foreground">Minimum deposit.</strong> The
            minimum deposit is ₦1,000.
          </li>
          <li>
            <strong className="text-foreground">Processing fee.</strong> You,
            the customer, pay the 1.5% Bachs processing fee on top of your
            deposit at checkout (capped at ₦2,000 per deposit). Example: if you
            deposit ₦2,000, you pay ₦2,030 at checkout and your wallet is
            credited with ₦2,000.
          </li>
          <li>
            <strong className="text-foreground">When your wallet is credited.</strong>{" "}
            Your wallet is credited only after a verified payment webhook from
            Bachs confirms your payment. Returning to the website or seeing a
            browser redirect or success page is not proof of payment on its own.
            If your wallet has not been credited after payment confirms, contact
            support with your payment reference.
          </li>
          <li>
            <strong className="text-foreground">Refunds go to your wallet only.</strong>{" "}
            Refunds for failed, expired, or canceled orders, and partial refunds
            for partially delivered SMM orders, are credited only to your
            non-withdrawable wallet. Refunds are never returned to a card or
            bank account.
          </li>
          <li>
            <strong className="text-foreground">Manifest errors.</strong> We may
            correct manifest errors, such as misquoted prices, incorrect wallet
            credits or debits, or duplicate charges, and adjust your wallet
            balance accordingly.
          </li>
          <li>
            <strong className="text-foreground">Chargebacks and disputes.</strong>{" "}
            Initiating a chargeback or payment dispute may result in suspension
            or closure of your account, and you remain responsible for any
            amounts owed.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          4. OTP verification numbers
        </h2>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            OTP numbers are supplied for one-time verification only. Each number
            is intended for a single verification attempt and is active only
            for a limited window; they are not long-term or rental numbers.
          </li>
          <li>
            Delivery of SMS codes depends on the target platform and upstream
            availability. We do not guarantee that every platform will accept a
            number or deliver a code.
          </li>
          <li>
            If no SMS or verification code arrives before the order expires, the
            held amount is automatically released and refunded to your wallet.
          </li>
          <li>
            Orders may fail for plain reasons such as the service being out of
            stock, no SMS being received, the order expiring, or the platform
            being unavailable. Failed orders are refunded to your wallet.
          </li>
          <li>
            <strong className="text-foreground">Third-party platform risk.</strong>{" "}
            Third-party platforms may reject, limit, suspend, or ban accounts
            created with temporary numbers, or may refuse to accept such
            numbers. AllOTP is not liable for any such bans, restrictions, or
            other actions taken by third-party platforms.
          </li>
          <li>
            Phone numbers and OTP codes are retained only as long as needed for
            support and reconciliation (up to 30 days), after which they are
            masked or purged.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          5. Social media growth (SMM) services
        </h2>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            SMM services are sold as fixed-quantity orders only. We do not offer
            drip-feed or scheduled delivery.
          </li>
          <li>
            Target links must be strict https:// URLs on the platform that
            matches the service you selected. We may reject links that are not
            https://, are malformed, or point to the wrong platform.
          </li>
          <li>
            <strong className="text-foreground">No overlapping orders.</strong>{" "}
            An active (non-terminal) order for the same normalized link and
            metric may not be duplicated. Overlapping orders are rejected. If
            you initiate an overlapping order elsewhere, the rejected or
            unfulfilled portion is non-refundable.
          </li>
          <li>
            If an order is only partially delivered, the undelivered portion is
            automatically refunded to your wallet.
          </li>
          <li>
            If an order is canceled, it receives a full refund to your wallet.
          </li>
          <li>
            Progress and completion depend on third-party providers. Timelines
            and delivery speeds shown on AllOTP are estimates, not guarantees,
            and delivery may be delayed or unavailable.
          </li>
          <li>
            We never need your password for an SMM order. Only submit links for
            pages or accounts you own or are authorised to manage.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          6. Acceptable use and prohibited conduct
        </h2>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            You must comply with our{" "}
            <Link href="/acceptable-use" className={linkClass}>
              Acceptable Use Policy
            </Link>
            , all applicable laws, and the terms of any third-party platform you
            use our services with.
          </li>
          <li>
            Prohibited activities include fraud, scams, phishing, impersonation,
            illegal content, harassment, money laundering, use of stolen payment
            methods, creating accounts to evade bans or enforcement, bulk
            automated abuse of verification systems (including attempts to
            bypass rate limits or circuit breakers), unauthorised reselling of
            AllOTP numbers or services, submitting non-https or wrong-platform
            SMM links, and buying spam or engagement for deceptive purposes.
          </li>
          <li>
            Violations may result in canceled orders, refusal of service,
            suspension or termination of your account, and forfeiture of your
            non-withdrawable wallet balance.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          7. Anonymized service tiers
        </h2>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            Services may be fulfilled by different infrastructure partners. We
            present anonymized service labels (for example, &quot;Option A —
            Standard&quot; and &quot;Option B — Backup&quot;) and never disclose
            provider names or provider costs, except where required by law.
          </li>
          <li>
            Tiers, routes, and underlying partners may change at our discretion
            to maintain availability or service quality.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          8. Disclaimers and limitation of liability
        </h2>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            Our services are provided &quot;as is&quot; and &quot;as
            available&quot;. We do not warrant uninterrupted, timely, secure, or
            error-free availability, or that any third-party platform will
            accept a number or deliver a code.
          </li>
          <li>
            To the fullest extent permitted by Nigerian law, AllOTP is not
            liable for indirect, incidental, special, consequential, or punitive
            damages, or for loss of profits, revenue, data, goodwill, or
            business opportunity, arising out of or relating to your use of
            AllOTP.
          </li>
          <li>
            To the fullest extent permitted by Nigerian law, our total
            aggregate liability for any claim relating to an order or service
            is limited to the amount you paid for that order or service.
          </li>
          <li>
            Nothing in these Terms excludes or limits liability that cannot be
            excluded or limited under applicable Nigerian law.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          9. Changes to these Terms
        </h2>
        <p className="leading-relaxed text-muted-foreground">
          We may update these Terms from time to time. The updated version will
          be posted on this page with a new &quot;Last updated&quot; date, and
          we may notify you of material changes through the website or by
          email. Your continued use of AllOTP after an update takes effect means
          you accept the revised Terms. If you do not agree, stop using AllOTP.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          10. Suspension and termination
        </h2>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            We may suspend or terminate your account, cancel pending orders, or
            refuse service at any time if you breach these Terms or the
            Acceptable Use Policy, or where required for legal, compliance, or
            security reasons.
          </li>
          <li>
            You may stop using AllOTP at any time and request account closure by
            contacting support.
          </li>
          <li>
            On termination, any non-withdrawable wallet balance is handled in
            accordance with these Terms and the Acceptable Use Policy, and may
            be forfeited where termination results from a violation. Where a
            refund is due, it is credited only to the non-withdrawable wallet.
          </li>
          <li>
            Provisions that by their nature should survive termination,
            including payment obligations, disclaimers, and limitations of
            liability, will continue to apply.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          11. Governing law
        </h2>
        <p className="leading-relaxed text-muted-foreground">
          These Terms are governed by the laws of the Federal Republic of
          Nigeria. The courts of Nigeria have jurisdiction over any dispute
          arising from or relating to these Terms or your use of AllOTP.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">12. Contact</h2>
        <p className="leading-relaxed text-muted-foreground">
          If you have questions about these Terms, contact us through the
          support details on our website or email{" "}
          <a href="mailto:allotpofficial@gmail.com" className={linkClass}>
            allotpofficial@gmail.com
          </a>
          .
        </p>
      </section>

      <footer className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border pt-6 text-sm text-muted-foreground">
        <Link href="/" className="hover:text-foreground hover:underline">
          ← Back to home
        </Link>
        <Link href="/acceptable-use" className="hover:text-foreground hover:underline">
          Acceptable Use Policy
        </Link>
      </footer>
    </main>
  );
}
