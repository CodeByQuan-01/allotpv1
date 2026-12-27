"use client";

import { Manrope } from "next/font/google";
import { Mail, Zap } from "lucide-react";
import { FaFacebook, FaInstagram, FaWhatsapp } from "react-icons/fa6";

const manrope = Manrope({ subsets: ["latin"] });

const iconSize = "size-9 shrink-0"; // 36px

// Inline so it matches the design: newer lucide CreditCard icons add a chip line
const Card = (
  <svg viewBox="0 0 24 24" className={iconSize} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="5" width="20" height="14" rx="2" />
    <path d="M2 10h20" />
  </svg>
);

const items = [
  // Icon colour is off-screen in the screenshot: Facebook blue is assumed
  { label: "Facebook", icon: <FaFacebook className={`${iconSize} text-[#1877F2]`} /> },
  { label: "Email OTP", icon: <Mail className={iconSize} /> },
  { label: "WhatsApp", icon: <FaWhatsapp className={`${iconSize} text-[#25D366]`} /> },
  { label: "Instagram", icon: <FaInstagram className={iconSize} style={{ fill: "url(#ig-gradient)" }} /> },
  // TODO: this label is cut off in the screenshot, replace with the real one
  { label: "Instant Delivery", icon: <Zap className={iconSize} /> },
];

function Row({ hidden = false }: { hidden?: boolean }) {
  // Items are repeated so one row stays wider than large screens
  return (
    <ul
      aria-hidden={hidden || undefined}
      className={`flex shrink-0 items-center gap-16 pr-16 ${hidden ? "motion-reduce:hidden" : "motion-reduce:flex-wrap motion-reduce:shrink motion-reduce:justify-center motion-reduce:gap-y-6 motion-reduce:px-6"}`}
    >
      {[...items, ...items].map((item, i) => (
        <li
          key={i}
          aria-hidden={i >= items.length || undefined}
          className={`flex items-center gap-3 whitespace-nowrap ${i >= items.length ? "motion-reduce:hidden" : ""}`}
        >
          <span aria-hidden className="flex">{item.icon}</span>
          <span className="text-2xl font-semibold uppercase">{item.label}</span>
        </li>
      ))}
    </ul>
  );
}

export function Marquee() {
  return (
    <section
      className={`${manrope.className} overflow-hidden border-b border-slate-100 bg-gradient-to-r from-[#fcfbff] via-white to-[#fcfbff] pb-12 pt-11`}
    >
      <style>{`@keyframes trust-marquee { to { transform: translateX(-50%); } }`}</style>

      <svg width="0" height="0" className="absolute" aria-hidden>
        <linearGradient id="ig-gradient" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f58529" />
          <stop offset="50%" stopColor="#dd2a7b" />
          <stop offset="100%" stopColor="#8134af" />
        </linearGradient>
      </svg>

      <h2 className="px-4 text-center text-[10px] font-semibold uppercase leading-4 tracking-[0.3em] text-slate-400">
        Trusted for global growth &amp; verification
      </h2>

      <div className="mt-8 flex w-max animate-[trust-marquee_50s_linear_infinite] text-slate-300 hover:[animation-play-state:paused] motion-reduce:w-full motion-reduce:animate-none">
        <Row />
        <Row hidden />
      </div>
    </section>
  );
}
