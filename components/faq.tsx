"use client";

import { useState } from "react";

interface FaqItem {
  q: string;
  a: string;
}

interface FaqCategory {
  id: string;
  label: string;
  heading: string;
  count: number;
  items: FaqItem[];
}

const FAQ_CATEGORIES: FaqCategory[] = [
  {
    id: "general",
    label: "General",
    heading: "Common questions",
    count: 6,
    items: [
      {
        q: "What is AllOTP?",
        a: "AllOTP is a prepaid wallet marketplace for Nigerian customers buying temporary SMS/OTP verification numbers and social media growth services. All pricing is in Naira.",
      },
      {
        q: "What services does AllOTP offer?",
        a: "We offer SMS OTP verification numbers for popular apps — WhatsApp, Telegram, Google/Gmail, and OpenAI/ChatGPT — plus social media growth for Instagram and TikTok (followers and likes). New services are added regularly.",
      },
      {
        q: "How do wallet deposits work?",
        a: "Fund your NGN wallet via bank transfer or OPay. Your balance updates as soon as your transfer is confirmed. Minimum deposit is ₦1,000. A 1.5% processing fee (capped at ₦2,000) is added on top at checkout and is paid by you, the customer.",
      },
      {
        q: "Can I withdraw unspent funds from my wallet?",
        a: "Wallet balances are non-withdrawable. Refunds for expired or failed orders go back to your wallet automatically. You can use your wallet balance for any future orders.",
      },
      {
        q: "Is AllOTP available outside Nigeria?",
        a: "Our services are primarily for Nigerian customers paying in Naira. We currently offer numbers for a selection of countries and are expanding coverage.",
      },
      {
        q: "How do I contact support?",
        a: "Email us at allotpofficial@gmail.com and we typically respond within 2-4 hours.",
      },
    ],
  },
  {
    id: "sms-otp",
    label: "SMS OTP",
    heading: "SMS OTP questions",
    count: 5,
    items: [
      {
        q: "How long does SMS OTP delivery take?",
        a: "Most SMS OTP codes are delivered within 1-5 minutes. If your order expires without receiving a code, you'll be automatically refunded to your wallet.",
      },
      {
        q: "Are the phone numbers real SIM cards?",
        a: "Yes, we use real non-VoIP mobile numbers backed by physical SIM cards. This ensures high delivery rates and avoids blocks from platforms like WhatsApp, Google, and Telegram.",
      },
      {
        q: "Can I reuse a phone number?",
        a: "Each SMS OTP order provides a unique phone number for one-time use. Once the code is delivered or the order expires, the number is released back to the pool.",
      },
      {
        q: "What platforms do you support?",
        a: "We currently support WhatsApp, Telegram, Google/Gmail, and OpenAI/ChatGPT, with more apps added regularly. See the services page for the current list.",
      },
      {
        q: "What if I don't receive the code?",
        a: "If you don't receive the code within the expiration window (usually 10-20 minutes), the order will automatically expire and you'll receive a full refund to your wallet.",
      },
    ],
  },
  {
    id: "smm",
    label: "Social Media Growth",
    heading: "Social media growth questions",
    count: 5,
    items: [
      {
        q: "What social media platforms do you support?",
        a: "We currently support Instagram and TikTok — followers and likes. More platforms and metrics are coming soon.",
      },
      {
        q: "Is my account password required?",
        a: "No, we only need your public profile link or username. We never ask for passwords or require access to your account.",
      },
      {
        q: "How long do social media orders take?",
        a: "Delivery times vary by service. You'll see an estimated delivery time before ordering, and in-progress orders show live delivery progress on your Orders page.",
      },
      {
        q: "Do you offer refill guarantees?",
        a: "Some services include refill guarantees if followers or likes drop. Check the service details before ordering — refill-enabled services will be marked clearly.",
      },
      {
        q: "What if my order doesn't complete?",
        a: "If an order doesn't complete or is canceled, you'll receive an automatic refund to your wallet. Partial completions are refunded proportionally.",
      },
    ],
  },
  {
    id: "api-developers",
    label: "API & Developers",
    heading: "API & developer questions",
    count: 4,
    items: [
      {
        q: "Does AllOTP have an API?",
        a: "Yes, we provide a REST API for developers who want to integrate our services into their applications. API access requires a business account and API key.",
      },
      {
        q: "How do I get API access?",
        a: "Contact us at allotpofficial@gmail.com to request API access. We'll review your use case and provide API documentation and credentials if approved.",
      },
      {
        q: "What are the API rate limits?",
        a: "Standard API access includes 100 requests per minute. Higher limits are available for business accounts with significant volume.",
      },
      {
        q: "Is there documentation available?",
        a: "Yes, comprehensive API documentation is available for approved developers, including endpoints, authentication, request/response formats, and code examples.",
      },
    ],
  },
];

export function AllotpFaq() {
  const [activeCategoryId, setActiveCategoryId] = useState<string>("general");
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  const activeCategory =
    FAQ_CATEGORIES.find((cat) => cat.id === activeCategoryId) ??
    FAQ_CATEGORIES[0];

  const handleCategoryChange = (id: string) => {
    setActiveCategoryId(id);
    setOpenIndex(0);
  };

  const handleToggleItem = (index: number) => {
    setOpenIndex((current) => (current === index ? null : index));
  };

  return (
    <div className="bg-[#FFFFFF] px-4 py-10 text-[#0F172A] antialiased sm:px-6 sm:py-16">
      <section
        aria-label="Frequently Asked Questions"
        className="mx-auto grid max-w-[1120px] grid-cols-1 items-start gap-5 lg:grid-cols-[332px_1fr] lg:gap-7"
      >
        {/* Left Sidebar */}
        <aside className="rounded-[20px] bg-[#DBEAFE] p-6 sm:px-[26px] sm:py-7">
          <div className="inline-flex items-center gap-[7px] rounded-full border border-[#BFDBFE] bg-[#FFFFFF] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#2563EB]">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2563EB]"
              aria-hidden="true"
            />
            HELP &amp; FAQ
          </div>

          <h1 className="mt-[22px] text-[28px] font-medium leading-[1.12] tracking-[-0.025em] text-[#0F172A] sm:text-[32px]">
            Frequently Asked
            <br />
            Questions About
            <br />
            <span className="text-[#2563EB]">
              AllOTP
              <br />
              Services
            </span>
          </h1>

          <p className="mt-4 text-[14px] leading-[1.55] text-[#0F172A]/70">
            Find quick answers about SMS OTP and social media growth. Choose a topic to get started.
          </p>

          <nav
            aria-label="FAQ Topics"
            className="mt-[26px] flex flex-col gap-[9px]"
          >
            {FAQ_CATEGORIES.map((cat) => {
              const isActive = cat.id === activeCategory.id;

              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => handleCategoryChange(cat.id)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] border px-3.5 py-[11px] text-left text-[13.5px] font-medium transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                    isActive
                      ? "border-[#2563EB] bg-[#2563EB] text-[#FFFFFF] shadow-[0_4px_14px_rgba(37,99,235,0.22)]"
                      : "border-[#BFDBFE] bg-[#FFFFFF] text-[#0F172A] hover:border-[#2563EB]"
                  }`}
                >
                  <span>{cat.label}</span>
                  <span
                    className={`inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold transition-colors duration-200 ${
                      isActive
                        ? "bg-[#FFFFFF]/25 text-[#FFFFFF]"
                        : "bg-[#DBEAFE] text-[#2563EB]"
                    }`}
                  >
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right Main Panel */}
        <main className="rounded-[20px] bg-[#DBEAFE] p-6 sm:px-8 sm:py-[30px]">
          <header className="mb-6 flex flex-col items-start justify-between gap-2.5 sm:flex-row sm:items-end sm:gap-4">
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#2563EB]">
                {activeCategory.label}
              </div>
              <h2 className="text-[24px] font-semibold leading-[1.2] tracking-[-0.02em] text-[#0F172A]">
                {activeCategory.heading}
              </h2>
            </div>

            <span className="whitespace-nowrap rounded-full border border-[#BFDBFE] bg-[#FFFFFF] px-3 py-[5px] text-[11.5px] font-medium text-[#0F172A]/70">
              {activeCategory.count}{" "}
              {activeCategory.count === 1 ? "answer" : "answers"}
            </span>
          </header>

          <div className="flex flex-col gap-3">
            {activeCategory.items.map((item, index) => {
              const isOpen = openIndex === index;
              const triggerId = `faq-trigger-${activeCategory.id}-${index}`;
              const panelId = `faq-panel-${activeCategory.id}-${index}`;

              return (
                <div
                  key={`${activeCategory.id}-${index}`}
                  className={`overflow-hidden rounded-[14px] border border-[#BFDBFE] bg-[#FFFFFF] transition-shadow duration-200 ${
                    isOpen ? "shadow-[0_2px_12px_rgba(15,23,42,0.06)]" : ""
                  }`}
                >
                  <button
                    id={triggerId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => handleToggleItem(index)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-4 bg-transparent px-[22px] py-[18px] text-left text-[15px] font-semibold leading-[1.4] transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#2563EB] ${
                      isOpen
                        ? "text-[#2563EB]"
                        : "text-[#0F172A] hover:text-[#2563EB]"
                    }`}
                  >
                    <span>{item.q}</span>

                    <span
                      aria-hidden="true"
                      className={`grid h-7 w-7 shrink-0 place-items-center rounded-full transition-colors duration-200 ${
                        isOpen
                          ? "bg-[#2563EB] text-[#FFFFFF]"
                          : "bg-[#DBEAFE] text-[#2563EB]"
                      }`}
                    >
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 12 12"
                        fill="none"
                      >
                        <line
                          x1="1.5"
                          y1="6"
                          x2="10.5"
                          y2="6"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                        />
                        <line
                          x1="6"
                          y1="1.5"
                          x2="6"
                          y2="10.5"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          className={`origin-center transition-all duration-200 [transform-box:fill-box] ${
                            isOpen
                              ? "scale-y-0 opacity-0"
                              : "scale-y-100 opacity-100"
                          }`}
                        />
                      </svg>
                    </span>
                  </button>

                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={triggerId}
                    className={`grid transition-[grid-template-rows] duration-300 ease-out ${
                      isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                    }`}
                  >
                    <div className="min-h-0 overflow-hidden">
                      <div className="border-t border-[#DBEAFE] px-[22px] pb-5 pt-3.5 text-[14px] leading-[1.62] text-[#0F172A]/70">
                        {item.a}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </main>
      </section>
    </div>
  );
}
