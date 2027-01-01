import Link from "next/link";

export const metadata = {
  title: "Acceptable Use Policy — AllOTP",
  description:
    "Rules for using AllOTP's temporary SMS/OTP verification numbers and social media growth services, including prohibited activities and geo-restrictions.",
};

const linkClass =
  "font-medium text-primary underline underline-offset-4 hover:text-primary/80";

export default function AcceptableUsePage() {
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
          Acceptable Use Policy
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Last updated: 29 December 2026
        </p>
      </header>

      <p className="leading-relaxed text-muted-foreground mb-4">
        This Acceptable Use Policy (&quot;Policy&quot;) applies to every AllOTP
        customer and to all use of the AllOTP website, prepaid wallet, OTP
        verification numbers, and social media growth (SMM) services. It forms
        part of our{" "}
        <Link href="/terms" className={linkClass}>
          Terms of Service
        </Link>
        . Violations may result in canceled orders, suspension or termination of
        your account, and forfeiture of your wallet balance (which is
        non-withdrawable).
      </p>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          1. Your responsibilities
        </h2>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            You are responsible for how you use temporary phone numbers, OTP
            codes, and SMM services purchased through AllOTP.
          </li>
          <li>
            Use OTP numbers only for lawful verification of accounts you are
            authorised to create, and use SMM services only for pages or
            accounts you own or are authorised to manage.
          </li>
          <li>
            You must comply with all applicable laws, including the laws of the
            Federal Republic of Nigeria, and with the terms, rules, and policies
            of any third-party platform you interact with.
          </li>
          <li>
            You are responsible for the accuracy of the information and links
            you submit to AllOTP.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          2. Prohibited activities
        </h2>
        <p className="leading-relaxed text-muted-foreground mb-2">
          You must not use AllOTP, or allow anyone else to use your account, to
          do any of the following:
        </p>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            Commit fraud, scams, phishing, identity theft, or impersonation, or
            engage in deceptive schemes of any kind.
          </li>
          <li>
            Access, create, or promote illegal content or illegal activity,
            including harassment, threats, hate speech, abuse, or spam.
          </li>
          <li>
            Launder money, finance terrorism, evade sanctions, or use stolen,
            unauthorised, or fraudulent payment methods or bank accounts.
          </li>
          <li>
            Create accounts to evade bans, suspensions, verification limits, or
            enforcement action by AllOTP or any third-party platform.
          </li>
          <li>
            Engage in bulk automated abuse of verification systems, including
            automation designed to bypass rate limits, circuit breakers,
            anti-abuse controls, or other safeguards.
          </li>
          <li>
            Resell, sublicense, redistribute, or otherwise commercially exploit
            AllOTP numbers, accounts, wallet balances, or services without our
            prior written authorisation.
          </li>
          <li>
            Submit non-https links, malformed links, links to the wrong
            platform, or links you are not authorised to promote for SMM
            services, or attempt to place duplicate or overlapping orders.
          </li>
          <li>
            Buy spam or engagement for deceptive purposes, including fake
            reviews, inflated metrics intended to mislead consumers, or
            activity that violates third-party platform terms.
          </li>
          <li>
            Violate the terms of service, rules, or policies of any third-party
            platform, including by using temporary numbers or SMM services to
            circumvent their enforcement systems.
          </li>
          <li>
            Attempt to circumvent AllOTP&apos;s geo-restrictions using VPNs,
            proxies, or other anonymising tools.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          3. Third-party platforms and ban risk
        </h2>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            Third-party platforms may reject, restrict, suspend, or permanently
            ban accounts created or boosted with temporary numbers or SMM
            services. They may also remove followers, views, or other engagement
            from a target account.
          </li>
          <li>
            AllOTP does not control third-party platforms and is not responsible
            or liable for any such rejection, restriction, suspension, ban, or
            removal, or for any resulting loss of access, data, or revenue.
          </li>
          <li>
            You use temporary numbers and SMM services at your own risk with
            respect to the rules of the platforms you use them on.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          4. Geo-restrictions
        </h2>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            AllOTP blocks access based on Cloudflare country headers from Iran
            (IR), North Korea (KP), and Myanmar (MM).
          </li>
          <li>
            You must not attempt to circumvent these geo-restrictions, including
            by using VPNs, proxies, or other tools designed to disguise your
            location.
          </li>
          <li>
            Attempting to access AllOTP from a blocked country or to circumvent
            geo-restrictions may result in suspension or termination of your
            account.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          5. Wallet consequences
        </h2>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            AllOTP wallets are non-withdrawable. Refunds are credited only to
            the non-withdrawable wallet and are never paid out to a card or bank
            account.
          </li>
          <li>
            Violations of this Policy may lead to suspension or termination of
            your account and forfeiture of your wallet balance.
          </li>
          <li>
            Chargebacks or disputed deposits may result in account closure.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          6. Enforcement and compensation
        </h2>
        <ul className="list-disc pl-6 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            We may investigate suspected violations and may cancel orders,
            refuse service, restrict or suspend accounts, and remove or refuse
            content where we believe this Policy or our Terms of Service has
            been violated.
          </li>
          <li>
            We may report unlawful activity to law enforcement, regulators, or
            affected third parties, and cooperate with their investigations.
          </li>
          <li>
            You agree to compensate AllOTP for any losses, damages, claims,
            liabilities, and reasonable costs (including legal fees) arising
            from your violation of this Policy or misuse of our services.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          7. Reporting abuse and contact
        </h2>
        <p className="leading-relaxed text-muted-foreground">
          To report abuse, a violation of this Policy, or suspicious activity,
          contact us through the support details on our website or email{" "}
          <a href="mailto:allotpofficial@gmail.com" className={linkClass}>
            allotpofficial@gmail.com
          </a>
          . Please include the relevant account or order reference so we can
          investigate.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold mt-8 mb-2">
          8. Changes to this Policy
        </h2>
        <p className="leading-relaxed text-muted-foreground">
          We may update this Policy from time to time. The updated version will
          be posted on this page with a new &quot;Last updated&quot; date. Your
          continued use of AllOTP after an update takes effect means you accept
          the revised Policy.
        </p>
      </section>

      <footer className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border pt-6 text-sm text-muted-foreground">
        <Link href="/" className="hover:text-foreground hover:underline">
          ← Back to home
        </Link>
        <Link href="/terms" className="hover:text-foreground hover:underline">
          Terms of Service
        </Link>
      </footer>
    </main>
  );
}
