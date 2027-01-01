"use client";

import { Manrope } from "next/font/google";
import { Zap } from "lucide-react";
import {
  FaInstagram,
  FaTelegram,
  FaTiktok,
  FaWhatsapp,
} from "react-icons/fa6";

const manrope = Manrope({ subsets: ["latin"] });

const iconSize = "size-9 shrink-0"; // 36px

// Only platforms/services AllOTP actually sells today (OTP: WhatsApp,
// Telegram · SMM: Instagram, TikTok) plus a real differentiator.
const items = [
  { label: "WhatsApp", icon: <FaWhatsapp className={`${iconSize} text-[#25D366]`} /> },
  { label: "Telegram", icon: <FaTelegram className={`${iconSize} text-[#26A5E4]`} /> },
  { label: "Instagram", icon: <FaInstagram className={iconSize} style={{ fill: "url(#ig-gradient)" }} /> },
  { label: "TikTok", icon: <FaTiktok className={`${iconSize} text-[#0F172A]`} /> },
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
