"use client";

import { useState, useEffect } from "react";
import { ArrowRight, Info, Mail } from "lucide-react";
import { FaWhatsapp } from "react-icons/fa6";

export function ServicesSection() {
  const [timeLeft, setTimeLeft] = useState(600);

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft((prev) => (prev <= 0 ? 600 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  return (
    <section className="px-4 py-12 md:py-16">
      <div className="mx-auto max-w-7xl">
        <div className="grid gap-6 lg:grid-cols-12">
          {/* SMS OTP Card */}
          <article className="lg:col-span-7 bg-[#DBEAFE] rounded-[28px] p-7 flex flex-col justify-end gap-6">
            <span className="self-end bg-white rounded-full px-3.5 py-2 text-[11px] font-semibold uppercase">
              190+ countries
            </span>
            <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr] items-center">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[rgba(15,23,42,0.68)]">
                  SMS OTP
                </p>
                <h2 className="text-[23px] md:text-[27px] font-medium tracking-[-0.02em] my-2 mb-3.5">
                  Instant OTP verifications
                </h2>
                <p className="text-sm leading-relaxed text-[rgba(15,23,42,0.68)]">
                  Real non-VoIP mobile numbers backed by physical SIMs — with strong US numbers, fast code
                  delivery and coverage for WhatsApp, Google, Telegram and 300+ platforms.
                </p>
                <ul className="flex flex-wrap gap-2 mt-4.5">
                  {["Non-VoIP SIMs", "300+ platforms", "Fast delivery"].map((chip) => (
                    <li
                      key={chip}
                      className="bg-white border border-[#BFDBFE] rounded-xl px-3 py-1.5 text-xs"
                    >
                      {chip}
                    </li>
                  ))}
                </ul>
                <a
                  href="#"
                  className="inline-flex items-center gap-2 mt-5 text-[#2563EB] font-semibold text-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2563EB] rounded"
                >
                  Explore virtual numbers <Info size={16} />
                </a>
              </div>
              <div className="bg-white rounded-[20px] p-4 min-w-0">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-full bg-[#DBEAFE] grid place-items-center flex-none">
                    <FaWhatsapp size={18} className="text-[#25D366]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold">SMS verification received</p>
                    <p className="text-[11px] text-[rgba(15,23,42,0.68)]">USA (+1) · just now</p>
                  </div>
                  <span className="flex-none text-[10px] font-bold text-[#047857] bg-[#ECFDF5] rounded-full px-2.5 py-1">
                    VERIFIED
                  </span>
                </div>
                <div className="bg-[#DBEAFE] rounded-[14px] p-3.5 mt-3.5">
                  <p className="text-[11px] text-[rgba(15,23,42,0.68)]">Your WhatsApp code</p>
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-2 mt-1.5">
                    <span className="font-mono font-bold text-2xl sm:text-[28px] tracking-[0.1em] whitespace-nowrap">849–203</span>
                    <span className="text-[11px] tabular-nums whitespace-nowrap">
                      Expires in {formatTime(timeLeft)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </article>

          {/* Rentals Card */}
          <article className="lg:col-span-5 bg-[#DBEAFE] rounded-[28px] p-7 flex flex-col justify-end gap-6">
            <span className="self-end bg-white rounded-full px-3.5 py-2 text-[11px] font-semibold uppercase">
              1–12 months
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[rgba(15,23,42,0.68)]">
                Rentals
              </p>
              <h2 className="text-[23px] md:text-[27px] font-medium tracking-[-0.02em] my-2 mb-3.5">
                Rent virtual numbers long-term
              </h2>
              <p className="text-sm leading-relaxed text-[rgba(15,23,42,0.68)]">
                Keep the same number for days, weeks or months. Ideal for WhatsApp Business, Telegram,
                Instagram and multi-factor authentication.
              </p>
              <a
                href="#"
                className="inline-flex items-center gap-2 mt-5 text-[#2563EB] font-semibold text-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2563EB] rounded"
              >
                Start renting a number <Info size={16} />
              </a>
            </div>
            <div className="bg-white rounded-[20px] p-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="text-xl leading-none">🇺🇸</span>
                  <span className="font-mono">+1 (929) 555–0182</span>
                </div>
                <span className="flex items-center gap-1.5 text-[11px] bg-[#DBEAFE] rounded-full px-2.5 py-1">
                  <FaWhatsapp size={12} className="text-[#25D366]" />
                  WhatsApp Business
                </span>
              </div>
              <div className="h-1.5 rounded-[9px] bg-[#BFDBFE] my-4">
                <div className="w-3/4 h-full rounded-[inherit] bg-[#2563EB]"></div>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[rgba(15,23,42,0.68)]">
                <span>45 days remaining</span>
                <span>Active rental</span>
              </div>
            </div>
          </article>

          {/* Email OTP Card */}
          <article className="lg:col-span-12 bg-[#DBEAFE] rounded-[28px] p-7 flex flex-col justify-end gap-6">
            <span className="self-end bg-white rounded-full px-3.5 py-2 text-[11px] font-semibold uppercase">
              Instant inbox
            </span>
            <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr] items-center">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[rgba(15,23,42,0.68)]">
                  Email OTP
                </p>
                <h2 className="text-[23px] md:text-[27px] font-medium tracking-[-0.02em] my-2 mb-3.5">
                  Email OTP verification
                </h2>
                <p className="text-sm leading-relaxed text-[rgba(15,23,42,0.68)]">
                  Get a temporary email address to receive verification codes for platforms that send OTP by
                  email instead of SMS.
                </p>
                <a
                  href="#"
                  className="inline-flex items-center gap-2 mt-5 text-[#2563EB] font-semibold text-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2563EB] rounded"
                >
                  Get email OTP <Info size={16} />
                </a>
              </div>
              <div className="bg-white rounded-[20px] p-4 min-w-0">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-full bg-[#DBEAFE] grid place-items-center flex-none">
                    <Mail size={18} className="text-[#2563EB]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold font-mono truncate">temp@allotp.email</p>
                    <p className="text-[11px] text-[rgba(15,23,42,0.68)]">Active</p>
                  </div>
                  <span className="flex-none text-[10px] font-bold text-[#047857] bg-[#ECFDF5] rounded-full px-2.5 py-1">
                    ACTIVE
                  </span>
                </div>
                <div className="bg-[#DBEAFE] rounded-[14px] p-3.5 mt-3.5">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <p className="text-[11px] text-[rgba(15,23,42,0.68)] truncate">From: no-reply@platform.com</p>
                    <p className="text-[11px] text-[rgba(15,23,42,0.68)] whitespace-nowrap">2 min ago</p>
                  </div>
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-2 mt-1.5">
                    <span className="font-mono font-bold text-2xl sm:text-[28px] tracking-[0.1em] whitespace-nowrap">725–184</span>
                  </div>
                </div>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
