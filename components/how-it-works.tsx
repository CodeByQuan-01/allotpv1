"use client";

import { useState, useEffect, useRef } from "react";

// Set to 1 to show only Step 01 on initial load
const INITIAL_VISIBLE = 2;

/* ============================================================================
   Scroll-Reveal & Progressive Line Fill Hook
   ============================================================================ */

/**
 * Manages one-time scroll reveals for timeline steps and progressive
 * vertical line fill strictly tied to the user's scroll position.
 *
 * @param {number} totalSteps - Total number of steps in the timeline.
 */
function useTimelineReveal(totalSteps: number) {
  const [visibleSteps, setVisibleSteps] = useState<Set<number>>(
    () => new Set(Array.from({ length: Math.min(INITIAL_VISIBLE, totalSteps) }, (_, i) => i))
  );
  const [lineProgress, setLineProgress] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  const timelineRef = useRef<HTMLOListElement>(null);
  const stepRefs = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const mediaQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const showAllImmediately = () => {
      setReducedMotion(true);
      setVisibleSteps(new Set(Array.from({ length: totalSteps }, (_, i) => i)));
      setLineProgress(1);
    };

    if (mediaQuery?.matches) {
      showAllImmediately();
      return undefined;
    }

    // Reveal each hidden step only after it rises 25% above the bottom edge
    const observer =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                const idx = Number(entry.target.getAttribute("data-step-index"));
                if (Number.isNaN(idx)) return;

                setVisibleSteps((prev) => {
                  if (prev.has(idx)) return prev;
                  const next = new Set(prev);
                  next.add(idx);
                  return next;
                });

                // Unobserve once revealed so steps never disappear on scroll up
                observer?.unobserve(entry.target);
              });
            },
            { threshold: 0.2, rootMargin: "0px 0px -25% 0px" }
          )
        : null;

    if (observer) {
      stepRefs.current.forEach((el, idx) => {
        if (el && idx >= INITIAL_VISIBLE) {
          observer.observe(el);
        }
      });
    } else {
      showAllImmediately();
      return undefined;
    }

    let rafId: number | null = null;

    const updateProgress = () => {
      const el = timelineRef.current;
      if (!el) return;

      const rect = el.getBoundingClientRect();
      if (rect.height <= 0) return;

      const triggerY = window.innerHeight * 0.62;
      const rawProgress = (triggerY - rect.top) / rect.height;
      const clampedProgress = Math.max(0, Math.min(1, rawProgress));

      // Safeguard: ensure final steps & line fill complete at bottom of page
      const isAtBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24;

      if (isAtBottom) {
        setLineProgress(1);
        setVisibleSteps((prev) => {
          if (prev.size === totalSteps) return prev;
          return new Set(Array.from({ length: totalSteps }, (_, i) => i));
        });
        observer.disconnect();
      } else {
        setLineProgress(clampedProgress);
      }
    };

    const handleScrollOrResize = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        updateProgress();
        rafId = null;
      });
    };

    const handleMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        showAllImmediately();
        observer.disconnect();
      }
    };

    updateProgress();

    window.addEventListener("scroll", handleScrollOrResize, { passive: true });
    window.addEventListener("resize", handleScrollOrResize, { passive: true });
    mediaQuery?.addEventListener?.("change", handleMotionChange);

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", handleScrollOrResize);
      window.removeEventListener("resize", handleScrollOrResize);
      mediaQuery?.removeEventListener?.("change", handleMotionChange);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [totalSteps]);

  return { visibleSteps, lineProgress, reducedMotion, timelineRef, stepRefs };
}

/* ============================================================================
   Inline SVG Icon Components (Zero External Dependencies)
   ============================================================================ */

function NigeriaFlagIcon({ className = "w-[18px] h-[12px] rounded-[2px] shrink-0" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 18 12" aria-hidden="true">
      <rect width="18" height="12" fill="#008751" />
      <rect x="6" width="6" height="12" fill="#FFFFFF" />
    </svg>
  );
}

function BankIcon({ className = "w-4 h-4 shrink-0" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="#2563EB"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 10h18L12 4 3 10z" />
      <path d="M5 10v7" />
      <path d="M9.5 10v7" />
      <path d="M14.5 10v7" />
      <path d="M19 10v7" />
      <path d="M3 20h18" />
    </svg>
  );
}

function WhatsAppIcon({ className = "w-[18px] h-[18px] shrink-0" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="#25D366" />
      <path
        d="M16.6 14.3c-.2-.1-1.3-.6-1.5-.7-.2-.1-.4-.1-.5.1-.1.2-.6.7-.7.9-.1.1-.3.2-.5.1-.2-.1-.9-.3-1.8-1.1-.7-.6-1.1-1.3-1.2-1.5-.1-.2 0-.4.1-.5.1-.1.2-.3.3-.4.1-.1.1-.2.2-.3.1-.1 0-.3 0-.4-.1-.1-.5-1.2-.7-1.6-.2-.4-.4-.4-.5-.4h-.4c-.1 0-.4.1-.6.3-.2.2-.8.8-.8 1.9 0 1.1.8 2.2.9 2.3.1.1 1.6 2.5 3.9 3.4 1.9.7 2.3.6 2.7.5.4-.1 1.3-.5 1.5-1 .2-.5.2-.9.1-1-.1-.1-.2-.1-.4-.2z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function GmailIcon({ className = "w-[18px] h-[18px] shrink-0" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <rect
        x="2"
        y="5"
        width="20"
        height="14"
        rx="2.5"
        fill="#FFFFFF"
        stroke="#BFDBFE"
        strokeWidth="1"
      />
      <path
        d="M4 18V8.5l8 5.8 8-5.8V18"
        fill="none"
        stroke="#EA4335"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path d="M4 8.5V18" stroke="#4285F4" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M20 8.5V18" stroke="#34A853" strokeWidth="2.4" strokeLinecap="round" />
      <path
        d="M4 7.5l8 6 8-6"
        fill="none"
        stroke="#FBBC05"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function InstagramIcon({ gradientId, className = "w-[18px] h-[18px] shrink-0" }: { gradientId: string; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#FCAF45" />
          <stop offset="25%" stopColor="#F56040" />
          <stop offset="50%" stopColor="#E1306C" />
          <stop offset="75%" stopColor="#C13584" />
          <stop offset="100%" stopColor="#833AB4" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill={`url(#${gradientId})`} />
      <rect
        x="5.75"
        y="5.75"
        width="12.5"
        height="12.5"
        rx="3.75"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="1.75"
      />
      <circle cx="12" cy="12" r="3" fill="none" stroke="#FFFFFF" strokeWidth="1.75" />
      <circle cx="15.85" cy="8.15" r="0.95" fill="#FFFFFF" />
    </svg>
  );
}

/* ============================================================================
   Reusable Timeline Subcomponents
   ============================================================================ */

function OrderRow({ icon, title, subtitle, status }: { icon: React.ReactNode; title: string; subtitle: string; status: string }) {
  return (
    <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#DBEAFE]/40 border border-[#BFDBFE]/60">
      <div className="w-6 h-6 grid place-items-center shrink-0">{icon}</div>
      <div className="flex-1 min-w-0">
        <div className="text-[11px] font-semibold text-[#0F172A] leading-tight truncate">
          {title}
        </div>
        <div className="text-[9.5px] text-[#0F172A]/60 leading-tight truncate">{subtitle}</div>
      </div>
      <span className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#BFDBFE] text-[#2563EB] text-[8.5px] font-semibold tracking-[0.06em] uppercase whitespace-nowrap">
        {status}
      </span>
    </div>
  );
}

function TimelineStep({
  index,
  badge,
  title,
  description,
  isVisible,
  reducedMotion,
  stepRef,
  children,
}: {
  index: number;
  badge: string;
  title: string;
  description: string;
  isVisible: boolean;
  reducedMotion: boolean;
  stepRef: (el: HTMLLIElement | null) => void;
  children: React.ReactNode;
}) {
  // Odd visual steps (index 0, 2): Card Left / Copy Right on md+
  // Even visual steps (index 1, 3): Copy Left (right-aligned) / Card Right on md+
  const isOdd = index % 2 === 0;

  const copyMotion = reducedMotion
    ? "opacity-100 translate-y-0"
    : `transition-all duration-500 ease-out ${
        isVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8 pointer-events-none"
      }`;

  const cardMotion = reducedMotion
    ? "opacity-100 translate-y-0"
    : `transition-all duration-500 delay-100 ease-out ${
        isVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-10 pointer-events-none"
      }`;

  const nodeStateClasses = isVisible
    ? "bg-[#2563EB] text-[#FFFFFF] border-transparent scale-100 ring-[5px] ring-[#DBEAFE]/70 shadow-md"
    : "bg-[#FFFFFF] text-[#2563EB] border-2 border-[#BFDBFE] scale-90";

  return (
    <li
      ref={stepRef}
      data-step-index={index}
      className="relative grid grid-cols-[36px_minmax(0,1fr)] gap-x-5 gap-y-5 items-start md:grid-cols-[minmax(0,1fr)_88px_minmax(0,1fr)] md:gap-x-0 md:gap-y-0 md:items-center"
    >
      {/* Numbered Node (Locked Directly on Center/Left Track) */}
      <span
        aria-hidden="true"
        className={[
          "col-start-1 row-start-1 md:col-start-2 justify-self-center relative z-10",
          "w-9 h-9 rounded-full grid place-items-center text-[11px] font-semibold tracking-[0.04em]",
          reducedMotion ? "" : "transition-all duration-500 ease-out",
          nodeStateClasses,
        ].join(" ")}
      >
        {`0${index + 1}`}
      </span>

      {/* Copy Column */}
      <div
        className={[
          "col-start-2 row-start-1 justify-self-start text-left max-w-full md:max-w-[380px]",
          isOdd
            ? "md:col-start-3 md:justify-self-start md:text-left"
            : "md:col-start-1 md:justify-self-end md:text-right",
          copyMotion,
        ].join(" ")}
      >
        <span className="inline-block px-3 py-1 rounded-full bg-[#DBEAFE] text-[#2563EB] text-[10px] font-semibold tracking-[0.08em] uppercase mb-3.5">
          {badge}
        </span>
        <h2 className="text-[1.45rem] sm:text-[1.6rem] md:text-[1.8rem] font-semibold tracking-[-0.025em] leading-[1.2] text-[#0F172A] mb-3">
          {title}
        </h2>
        <p className="text-[0.92rem] leading-[1.62] text-[#0F172A]/75">{description}</p>
      </div>

      {/* Mockup Card Column */}
      <div
        className={[
          "col-start-2 row-start-2 justify-self-start w-full max-w-[360px] md:row-start-1 md:max-w-[332px]",
          isOdd ? "md:col-start-1 md:justify-self-end" : "md:col-start-3 md:justify-self-start",
          cardMotion,
        ].join(" ")}
      >
        <div className="bg-[#FFFFFF] rounded-[20px] p-[22px] border border-[#BFDBFE] shadow-[0_12px_36px_rgba(37,99,235,0.06),0_1px_2px_rgba(15,23,42,0.04)] hover:-translate-y-0.5 hover:shadow-[0_16px_40px_rgba(37,99,235,0.1),0_2px_4px_rgba(15,23,42,0.04)] transition-all duration-200">
          {children}
        </div>
      </div>
    </li>
  );
}

/* ============================================================================
   Main Exported Component
   ============================================================================ */

export function HowItWorks() {
  const { visibleSteps, lineProgress, reducedMotion, timelineRef, stepRefs } =
    useTimelineReveal(4);

  // Step 01 demo form feedback state
  const [formSubmitted, setFormSubmitted] = useState(false);

  const handleSignupSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setFormSubmitted(true);
    window.setTimeout(() => {
      setFormSubmitted(false);
    }, 1800);
  };

  return (
    <div
      className="bg-[#FFFFFF] text-[#0F172A] antialiased"
      style={{
        fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      {/* How AllOtp Works Section */}
      <section
        aria-labelledby="how-it-works-title"
        className="max-w-[1120px] mx-auto px-5 sm:px-6 pt-16 pb-36"
      >
        {/* Header */}
        <header className="text-center max-w-[720px] mx-auto mb-16 md:mb-20">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#DBEAFE] border border-[#BFDBFE] text-[#2563EB] text-[10.5px] font-semibold tracking-[0.09em] uppercase mb-4">
            <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB]" aria-hidden="true" />
            <span>How It Works</span>
          </div>
          <h1
            id="how-it-works-title"
            className="text-[1.9rem] sm:text-[2.35rem] md:text-[2.75rem] font-semibold tracking-[-0.03em] leading-[1.15] text-[#0F172A] mb-3.5"
          >
            How AllOTP Works
          </h1>
          <p className="max-w-[540px] mx-auto text-[0.98rem] leading-[1.55] text-[#0F172A]/75">
            From creating your account to tracking every order — here is how AllOTP works in four
            simple steps.
          </p>
        </header>

        {/* Alternating 4-Step Vertical Timeline */}
        <ol
          ref={timelineRef}
          className="relative max-w-[960px] mx-auto flex flex-col gap-24 md:gap-36 py-2 list-none"
        >
          {/* Base Unfilled Vertical Track (#BFDBFE) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 left-[18px] md:left-1/2 -translate-x-1/2 w-[2px] bg-[#BFDBFE] rounded-full overflow-hidden"
          >
            {/* Progressive Scroll-Linked Blue Fill (#2563EB) */}
            <div
              className="w-full h-full bg-[#2563EB] origin-top will-change-transform"
              style={{
                transform: `scaleY(${lineProgress})`,
                transition: reducedMotion ? "none" : "transform 120ms ease-out",
              }}
            />
          </div>

          {/* Step 01 */}
          <TimelineStep
            index={0}
            badge="Step 01 / 04"
            title="Create your account"
            description="Sign up with your email and basic details, or continue with Google. Verify your email with the 6-digit code and your NGN wallet is created automatically."
            isVisible={visibleSteps.has(0)}
            reducedMotion={reducedMotion}
            stepRef={(el) => {
              stepRefs.current[0] = el;
            }}
          >
            <div className="flex items-center justify-end mb-3">
              <span className="inline-block px-2.5 py-1 rounded-full bg-[#DBEAFE] text-[#2563EB] text-[9px] font-semibold tracking-[0.06em] uppercase">
                Free Account
              </span>
            </div>
            <form onSubmit={handleSignupSubmit} autoComplete="off" className="flex flex-col gap-2.5">
              <input
                type="text"
                placeholder="Full name"
                aria-label="Full name"
                className="w-full h-9 px-3 rounded-[10px] border border-[#BFDBFE] bg-[#DBEAFE]/40 text-[#0F172A] placeholder:text-[#0F172A]/55 text-[11.5px] outline-none focus:border-[#2563EB] focus:bg-[#FFFFFF] focus:ring-2 focus:ring-[#DBEAFE] transition"
              />
              <input
                type="email"
                placeholder="Email address"
                aria-label="Email address"
                className="w-full h-9 px-3 rounded-[10px] border border-[#BFDBFE] bg-[#DBEAFE]/40 text-[#0F172A] placeholder:text-[#0F172A]/55 text-[11.5px] outline-none focus:border-[#2563EB] focus:bg-[#FFFFFF] focus:ring-2 focus:ring-[#DBEAFE] transition"
              />
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="6-digit email code"
                aria-label="6-digit email code"
                className="w-full h-9 px-3 rounded-[10px] border border-[#BFDBFE] bg-[#DBEAFE]/40 text-[#0F172A] placeholder:text-[#0F172A]/55 text-[11.5px] outline-none focus:border-[#2563EB] focus:bg-[#FFFFFF] focus:ring-2 focus:ring-[#DBEAFE] transition"
              />
              <button
                type="submit"
                className="w-full h-[38px] mt-0.5 rounded-[10px] bg-[#2563EB] hover:bg-[#2563EB]/90 active:translate-y-[1px] text-[#FFFFFF] text-[12px] font-medium cursor-pointer transition"
              >
                {formSubmitted ? "Account preview submitted" : "Create account"}
              </button>
            </form>
            <p className="mt-2.5 text-center text-[10px] leading-[1.45] text-[#0F172A]/60">
              Google sign-in supported
            </p>
          </TimelineStep>

          {/* Step 02 */}
          <TimelineStep
            index={1}
            badge="Step 02 / 04"
            title="Fund your wallet"
            description="Top up your NGN wallet by bank transfer to your dedicated virtual bank account. Your balance updates as soon as your transfer is confirmed."
            isVisible={visibleSteps.has(1)}
            reducedMotion={reducedMotion}
            stepRef={(el) => {
              stepRefs.current[1] = el;
            }}
          >
            <div className="mb-3">
              <span className="text-[9.5px] font-semibold tracking-[0.08em] uppercase text-[#0F172A]/60">
                Wallet Currency
              </span>
            </div>

            <div className="p-1 rounded-[10px] bg-[#DBEAFE]/40 border border-[#BFDBFE]">
              <div className="h-9 px-3 rounded-[7px] bg-[#FFFFFF] flex items-center justify-center gap-2 text-[11px] font-semibold text-[#0F172A] shadow-[0_2px_6px_rgba(15,23,42,0.05)]">
                <NigeriaFlagIcon />
                <span>NGN wallet</span>
              </div>
            </div>

            <p className="text-[9.5px] text-[#0F172A]/60 mt-2 mb-3.5">
              All transactions are settled in NGN.
            </p>

            <span className="text-[9.5px] font-semibold tracking-[0.08em] uppercase text-[#0F172A]/60">
              Funding Method
            </span>
            <div className="mt-2 h-[38px] rounded-[10px] bg-[#DBEAFE]/45 border border-[#BFDBFE] flex items-center justify-center gap-2 text-[11px] font-medium text-[#0F172A]">
              <BankIcon />
              <span>Bank transfer</span>
            </div>

            <p className="mt-2.5 text-[10px] leading-[1.45] text-[#0F172A]/60">
              Dedicated virtual bank account assigned automatically.
            </p>
          </TimelineStep>

          {/* Step 03 */}
          <TimelineStep
            index={2}
            badge="Step 03 / 04"
            title="Choose the service you need"
            description="Pick from SMS OTP, email OTP, or social media boost packages. Prices and availability are shown clearly before you confirm your order."
            isVisible={visibleSteps.has(2)}
            reducedMotion={reducedMotion}
            stepRef={(el) => {
              stepRefs.current[2] = el;
            }}
          >
            <div className="mb-3">
              <span className="text-[9.5px] font-semibold tracking-[0.08em] uppercase text-[#0F172A]/60">
                Services
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="h-[38px] px-3 rounded-[10px] bg-[#DBEAFE]/40 border border-[#BFDBFE]/70 hover:border-[#2563EB]/40 hover:bg-[#DBEAFE]/70 flex items-center gap-2 text-[10.5px] font-medium text-[#0F172A] transition">
                <WhatsAppIcon />
                <span>SMS OTP</span>
              </div>
              <div className="h-[38px] px-3 rounded-[10px] bg-[#DBEAFE]/40 border border-[#BFDBFE]/70 hover:border-[#2563EB]/40 hover:bg-[#DBEAFE]/70 flex items-center gap-2 text-[10.5px] font-medium text-[#0F172A] transition">
                <GmailIcon />
                <span>Email OTP</span>
              </div>
              <div className="col-span-2 h-[38px] px-3 rounded-[10px] bg-[#DBEAFE]/40 border border-[#BFDBFE]/70 hover:border-[#2563EB]/40 hover:bg-[#DBEAFE]/70 flex items-center justify-center gap-2 text-[10.5px] font-medium text-[#0F172A] transition">
                <InstagramIcon gradientId="ig-grad-services" />
                <span>Social Media Boost</span>
              </div>
            </div>

            <p className="mt-2.5 text-[10px] leading-[1.45] text-[#0F172A]/60">
              Clear upfront pricing before every order.
            </p>
          </TimelineStep>

          {/* Step 04 */}
          <TimelineStep
            index={3}
            badge="Step 04 / 04"
            title="Pay & track in one dashboard"
            description="Pay directly from your NGN wallet and follow every order in real time. Verification codes and boost updates appear as soon as they are ready, and expired SMS OTP orders are refunded automatically."
            isVisible={visibleSteps.has(3)}
            reducedMotion={reducedMotion}
            stepRef={(el) => {
              stepRefs.current[3] = el;
            }}
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-[9.5px] font-semibold tracking-[0.08em] uppercase text-[#0F172A]/60">
                Dashboard
              </span>
              <span className="inline-block px-2.5 py-1 rounded-full bg-[#DBEAFE] text-[#2563EB] text-[9px] font-semibold tracking-[0.06em] uppercase">
                Live Orders
              </span>
            </div>

            <div className="flex flex-col gap-2.5">
              <OrderRow
                icon={<WhatsAppIcon />}
                title="SMS OTP · USA"
                subtitle="Code received"
                status="READY"
              />
              <OrderRow
                icon={<GmailIcon />}
                title="Email OTP"
                subtitle="Verification code delivered"
                status="DELIVERED"
              />
              <OrderRow
                icon={<InstagramIcon gradientId="ig-grad-orders" />}
                title="Social Media Boost"
                subtitle="Instagram engagement running"
                status="ACTIVE"
              />
            </div>

            <p className="mt-2.5 text-[10px] leading-[1.45] text-[#0F172A]/60">
              Expired SMS OTP orders are refunded automatically.
            </p>
          </TimelineStep>
        </ol>
      </section>
    </div>
  );
}
