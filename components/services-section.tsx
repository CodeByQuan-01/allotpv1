import Link from "next/link";
import { Info } from "lucide-react";
import { FaWhatsapp } from "react-icons/fa6";

/**
 * Landing "how it works at a glance" band. Only the products AllOTP actually
 * sells today are linked: SMS OTP numbers (→ /services). Long-term number
 * rentals have a live backend but no storefront yet, so they are shown as
 * "Coming soon" rather than linking somewhere they can't be bought. (The old
 * Email-OTP card was removed — there is no email product in the catalog.)
 *
 * Server component: the previous fake live expiry countdown was removed, so
 * this section ships no client JavaScript.
 */
export function ServicesSection() {
  return (
    <section className="px-4 py-12 md:py-16">
      <div className="mx-auto max-w-7xl">
        <div className="grid gap-6 lg:grid-cols-12">
          {/* SMS OTP Card — live, orderable product */}
          <article className="lg:col-span-7 flex flex-col justify-end gap-6 rounded-[28px] bg-[#DBEAFE] p-7">
            <span className="self-end rounded-full bg-white px-3.5 py-2 text-[11px] font-semibold uppercase">
              Non-VoIP numbers
            </span>
            <div className="grid items-center gap-6 lg:grid-cols-[1.1fr_1fr]">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[rgba(15,23,42,0.68)]">
                  SMS OTP
                </p>
                <h2 className="my-2 mb-3.5 text-[23px] font-medium tracking-[-0.02em] md:text-[27px]">
                  Instant OTP verifications
                </h2>
                <p className="text-sm leading-relaxed text-[rgba(15,23,42,0.68)]">
                  Real non-VoIP mobile numbers for the apps you sign up to —
                  fast code delivery for WhatsApp, Telegram, Google, ChatGPT and
                  more.
                </p>
                <ul className="mt-4.5 flex flex-wrap gap-2">
                  {["Non-VoIP SIMs", "Popular apps", "Auto-refund"].map(
                    (chip) => (
                      <li
                        key={chip}
                        className="rounded-xl border border-[#BFDBFE] bg-white px-3 py-1.5 text-xs"
                      >
                        {chip}
                      </li>
                    ),
                  )}
                </ul>
                <Link
                  href="/services"
                  className="mt-5 inline-flex items-center gap-2 rounded text-sm font-semibold text-[#2563EB] hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2563EB]"
                >
                  Explore virtual numbers <Info size={16} />
                </Link>
              </div>
              <div className="min-w-0 rounded-[20px] bg-white p-4">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-[#DBEAFE]">
                    <FaWhatsapp size={18} className="text-[#25D366]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold">
                      SMS verification received
                    </p>
                    <p className="text-[11px] text-[rgba(15,23,42,0.68)]">
                      Your number · just now
                    </p>
                  </div>
                  <span className="flex-none rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[10px] font-bold text-[#047857]">
                    VERIFIED
                  </span>
                </div>
                <div className="mt-3.5 rounded-[14px] bg-[#DBEAFE] p-3.5">
                  <p className="text-[11px] text-[rgba(15,23,42,0.68)]">
                    Your verification code
                  </p>
                  <div className="mt-1.5 flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-end">
                    <span className="whitespace-nowrap font-mono text-2xl font-bold tracking-[0.1em] sm:text-[28px]">
                      849–203
                    </span>
                    <span className="whitespace-nowrap text-[11px] text-[rgba(15,23,42,0.68)]">
                      Appears in your Orders
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </article>

          {/* Rentals Card — backend live, storefront not yet built */}
          <article className="lg:col-span-5 flex flex-col justify-end gap-6 rounded-[28px] bg-[#DBEAFE] p-7">
            <span className="self-end rounded-full bg-white px-3.5 py-2 text-[11px] font-semibold uppercase">
              Coming soon
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[rgba(15,23,42,0.68)]">
                Rentals
              </p>
              <h2 className="my-2 mb-3.5 text-[23px] font-medium tracking-[-0.02em] md:text-[27px]">
                Rent virtual numbers long-term
              </h2>
              <p className="text-sm leading-relaxed text-[rgba(15,23,42,0.68)]">
                Keep the same number for days, weeks or months. Ideal for
                WhatsApp Business, Telegram, Instagram and multi-factor
                authentication.
              </p>
              <p className="mt-5 inline-flex items-center gap-2 rounded-full border border-[#BFDBFE] bg-white px-4 py-2 text-sm font-semibold text-[#0F172A]/70">
                Coming soon — join the waitlist at /services
              </p>
            </div>
            <div className="rounded-[20px] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="text-xl leading-none">🇳🇬</span>
                  <span className="font-mono">+234 ••• ••• 0182</span>
                </div>
                <span className="flex items-center gap-1.5 rounded-full bg-[#DBEAFE] px-2.5 py-1 text-[11px]">
                  <FaWhatsapp size={12} className="text-[#25D366]" />
                  WhatsApp Business
                </span>
              </div>
              <div className="my-4 h-1.5 rounded-[9px] bg-[#BFDBFE]">
                <div className="h-full w-1/3 rounded-[inherit] bg-[#2563EB]"></div>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[rgba(15,23,42,0.68)]">
                <span>Long-term numbers</span>
                <span>In development</span>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}