"use client";

import { useState, useEffect, useCallback } from 'react';

const EMAIL_ADDRESS = 'allotpofficial@gmail.com';
const CODEBYQUAN_URL = 'https://codebyquan.me';

const LEGAL_LINKS = [
  { label: 'Terms', href: '#terms', toast: 'Viewing Terms of Service' },
  { label: 'Privacy', href: '#privacy', toast: 'Viewing Privacy Policy' },
  { label: 'Cookies', href: '#cookies', toast: 'Viewing Cookie Policy' },
  { label: 'API', href: '#api', toast: 'Viewing API Documentation' },
  { label: 'Payments', href: '#payments', toast: 'Viewing Payments Policy' },
  { label: 'Refunds', href: '#refunds', toast: 'Viewing Refund Policy' },
];

/**
 * Exact Allotp Brand Logo Lockup (SVG mark + "llotp")
 */
function AllotpLogo() {
  return (
    <span className="inline-flex items-center text-[#2563EB] mb-6 select-none">
      <svg
        viewBox="0 0 64 64"
        fill="currentColor"
        className="shrink-0 size-8"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M14.76 35.04 L24.95 12.2 L30.96 30.71 L29.02 35.04Z M11.47 42.4 L14.06 36.6 L28.32 36.6 L25.73 42.4Z M6.24 54.08 L10.77 43.96 L25.03 43.96 L20.5 54.08Z M26 9.92 L38 9.92 L57.76 54.08 L43.5 54.08 L38.27 42.4 L27.53 42.4 L30.12 36.6 L35.68 36.6 L32 28.38Z" />
      </svg>
      <span className="text-[28px] font-bold tracking-tight leading-none -ml-0.5">
        llotp
      </span>
    </span>
  );
}

/**
 * Multicolor Gmail "M" Inline SVG
 */
function GmailIcon() {
  return (
    <svg
      width="20"
      height="15"
      viewBox="0 0 24 18"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      <path d="M1.636 18H5.455V8.727L0 4.636V16.364C0 17.268 0.732 18 1.636 18Z" fill="#4285F4" />
      <path d="M18.545 18H22.364C23.268 18 24 17.268 24 16.364V4.636L18.545 8.727V18Z" fill="#34A853" />
      <path d="M18.545 1.636V8.727L24 4.636V2.455C24 0.431 21.69 -0.723 20.073 0.491L18.545 1.636Z" fill="#FBBC04" />
      <path d="M5.455 8.727V1.636L12 6.545L18.545 1.636V8.727L12 13.636L5.455 8.727Z" fill="#EA4335" />
      <path d="M0 2.455V4.636L5.455 8.727V1.636L3.927 0.491C2.31 -0.723 0 0.431 0 2.455Z" fill="#C5221F" />
    </svg>
  );
}

/**
 * Purple Outline Speech Bubble Icon
 */
function ChatIcon() {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 20 20"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      <path
        d="M10 3C5.858 3 2.5 5.91 2.5 9.5C2.5 11.175 3.231 12.702 4.432 13.854C4.274 14.953 3.748 16.03 3.168 16.737C2.968 16.98 3.168 17.342 3.479 17.288C4.88 17.043 6.269 16.43 7.213 15.65C8.082 15.88 9.02 16 10 16C14.142 16 17.5 13.09 17.5 9.5C17.5 5.91 14.142 3 10 3Z"
        stroke="#2563EB"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Telegram Circular Paper-Plane Icon
 */
function TelegramIcon() {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 20 20"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="9.5" fill="#26A5E4" />
      <path
        d="M14.378 6.463L12.742 14.178C12.619 14.721 12.297 14.855 11.841 14.6L9.354 12.767L8.154 13.921C8.021 14.054 7.91 14.165 7.654 14.165L7.832 11.636L12.435 7.476C12.635 7.298 12.392 7.199 12.124 7.376L6.433 10.959L3.984 10.193C3.451 10.026 3.441 9.66 4.095 9.404L13.673 5.713C14.117 5.552 14.504 5.818 14.378 6.463Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

/**
 * Black TikTok Musical-Note Icon
 */
function TikTokIcon() {
  return (
    <svg
      width="16"
      height="19"
      viewBox="0 0 24 28"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      <path
        d="M19.59 6.69A4.83 4.83 0 0 1 15.82 2h-3.44v16.16a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V11.8a6.34 6.34 0 0 0-1-.08A6.33 6.33 0 0 0 3 18.05a6.34 6.34 0 0 0 10.82 4.48 6.27 6.27 0 0 0 1.86-4.48V9.48a8.18 8.18 0 0 0 4.78 1.52V7.56a4.85 4.85 0 0 1-.87-.87Z"
        fill="#0F172A"
      />
    </svg>
  );
}

/**
 * Diagonal Top-Right Arrow Icon
 */
function ArrowUpRightIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-[#94A3B8] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#2563EB]"
      aria-hidden="true"
    >
      <path d="M4.2 9.8L9.8 4.2" />
      <path d="M5.2 4.2H9.8V8.8" />
    </svg>
  );
}

/**
 * Reusable AllotpFooter Component
 */
export function AllotpFooter() {
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const currentYear = new Date().getFullYear();

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  useEffect(() => {
    if (!toastMessage) return undefined;
    const timer = setTimeout(() => {
      setToastMessage(null);
    }, 2600);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const handleCopyEmail = async (e: React.MouseEvent) => {
    e.preventDefault();
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(EMAIL_ADDRESS);
      } else {
        const tempInput = document.createElement('input');
        tempInput.value = EMAIL_ADDRESS;
        document.body.appendChild(tempInput);
        tempInput.select();
        document.execCommand('copy');
        document.body.removeChild(tempInput);
      }
      showToast(`Copied ${EMAIL_ADDRESS} to clipboard`);
    } catch {
      showToast(`Copied ${EMAIL_ADDRESS} to clipboard`);
    }
  };

  const handlePlaceholderClick = (message: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    showToast(message);
  };

  return (
    <footer
      className="w-full max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14"
      aria-label="Allotp footer"
    >
      {/* Rounded Lavender Hero/Contact Card */}
      <section className="bg-[#DBEAFE] rounded-[28px] p-7 sm:p-10 lg:p-14 grid lg:grid-cols-[1.15fr_1fr] gap-10 lg:gap-14 items-center">
        {/* Left Column */}
        <div className="flex flex-col items-start">
          <a
            href="#allotp"
            onClick={handlePlaceholderClick('Allotp home')}
            className="focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-lg transition-opacity hover:opacity-90"
            aria-label="Allotp"
          >
            <AllotpLogo />
          </a>

          <h2 className="text-3xl sm:text-[40px] lg:text-[44px] font-medium leading-[1.15] tracking-[-0.025em] text-[#0F172A] mb-5">
            One dashboard for{' '}
            <span className="text-[#2563EB]">every Allotp service.</span>
          </h2>

          <p className="text-[15px] sm:text-base leading-relaxed text-[#475569] max-w-[490px] mb-2.5">
            SMS OTP verification, email OTP, number rentals, and social media growth services
            — for Nigeria and supported countries.
          </p>

          <p className="text-[13px] text-[#64748B] mb-8">
            All services available with instant delivery and automatic refunds.
          </p>

          <div className="flex flex-wrap items-center gap-4">
            <a
              href="https://codebyquan.me"
              target="_blank"
              rel="noopener noreferrer"
              className="bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.98] text-white font-medium text-sm px-6 py-3.5 rounded-2xl transition-all shadow-sm hover:shadow cursor-pointer inline-block"
            >
              Need custom software?
            </a>

            <span className="text-[13px] text-[#64748B]">
              Built by{' '}
              <a
                href={CODEBYQUAN_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#2563EB] hover:text-[#1D4ED8] font-medium hover:underline"
              >
                CodeByQuan
              </a>
            </span>
          </div>
        </div>

        {/* Right Column */}
        <div className="w-full">
          <div className="text-[11px] font-semibold tracking-[0.16em] uppercase text-[#2563EB] mb-3.5">
            GET IN TOUCH
          </div>

          <div className="flex flex-col gap-3">
            {/* Full-width Email Card */}
            <a
              href={`mailto:${EMAIL_ADDRESS}`}
              onClick={handleCopyEmail}
              className="group bg-white rounded-2xl px-5 py-4 flex items-center justify-between gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-[0_6px_18px_rgba(15,23,42,0.06)] hover:-translate-y-0.5 transition-all text-[#0F172A] font-medium text-[15px]"
            >
              <span className="flex items-center gap-3 min-w-0">
                <GmailIcon />
                <span className="truncate">{EMAIL_ADDRESS}</span>
              </span>
              <ArrowUpRightIcon />
            </a>

            {/* 2-Column Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <a
                href="#chat-support"
                onClick={handlePlaceholderClick('Opening live support chat...')}
                className="group bg-white rounded-2xl px-5 py-4 flex items-center justify-between gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-[0_6px_18px_rgba(15,23,42,0.06)] hover:-translate-y-0.5 transition-all text-[#0F172A] font-medium text-[15px]"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <ChatIcon />
                  <span className="truncate">Chat with support</span>
                </span>
                <ArrowUpRightIcon />
              </a>

              <a
                href="#telegram"
                onClick={handlePlaceholderClick('Opening Telegram support...')}
                className="group bg-white rounded-2xl px-5 py-4 flex items-center justify-between gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-[0_6px_18px_rgba(15,23,42,0.06)] hover:-translate-y-0.5 transition-all text-[#0F172A] font-medium text-[15px]"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <TelegramIcon />
                  <span className="truncate">Telegram</span>
                </span>
                <ArrowUpRightIcon />
              </a>
            </div>

            {/* Full-width TikTok Card */}
            <a
              href="#tiktok"
              onClick={handlePlaceholderClick('Opening TikTok...')}
              className="group bg-white rounded-2xl px-5 py-4 flex items-center justify-between gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-[0_6px_18px_rgba(15,23,42,0.06)] hover:-translate-y-0.5 transition-all text-[#0F172A] font-medium text-[15px]"
            >
              <span className="flex items-center gap-3 min-w-0">
                <TikTokIcon />
                <span className="truncate">Follow us on TikTok</span>
              </span>
              <ArrowUpRightIcon />
            </a>
          </div>
        </div>
      </section>

      {/* Bottom Legal Bar */}
      <div className="mt-8 px-1 flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="flex flex-col gap-1.5">
          <div className="text-[15px] font-semibold text-[#0F172A]">
            © {currentYear} Allotp Ltd. All rights reserved.
          </div>
          <div className="text-[13.5px] text-[#64748B]">
            {/* Lagos, Nigeria · CAC: RC9665457 · */}24/7 Support via Telegram{' '}
            <a
              href="#telegram-bot"
              onClick={handlePlaceholderClick('Opening @allotp_support_bot on Telegram...')}
              className="hover:text-[#2563EB] hover:underline transition-colors"
            >
              @allotp_support_bot
            </a>
          </div>
          <div className="text-[13.5px] text-[#64748B]">
            A product of{' '}
            <a
              href={CODEBYQUAN_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#2563EB] hover:text-[#1D4ED8] hover:underline"
            >
              CodeByQuan
            </a>{' '}
            ·{' '}
            <a
              href={`mailto:${EMAIL_ADDRESS}`}
              onClick={handleCopyEmail}
              className="hover:text-[#2563EB] hover:underline transition-colors"
            >
              {EMAIL_ADDRESS}
            </a>
          </div>
        </div>

        <nav
          aria-label="Legal and developer navigation"
          className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[14px] text-[#475569]"
        >
          {LEGAL_LINKS.map((item) => (
            <a
              key={item.label}
              href={item.href}
              onClick={handlePlaceholderClick(item.toast)}
              className="hover:text-[#0F172A] transition-colors"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </div>

      {/* Accessible Auto-Dismissing Toast Notification */}
      <div
        role="status"
        aria-live="polite"
        className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[#0F172A] text-white text-sm font-medium px-4 py-2.5 rounded-full shadow-lg whitespace-nowrap transition-all duration-200 ${
          toastMessage
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 translate-y-3 pointer-events-none'
        }`}
      >
        {toastMessage || ''}
      </div>
    </footer>
  );
}
