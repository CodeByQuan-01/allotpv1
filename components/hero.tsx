"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Phone, Check, ShieldCheck } from "@phosphor-icons/react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function Hero() {
  return (
    <section className="relative px-4 py-8 md:py-14 overflow-hidden" style={{ backgroundColor: "#EFF6FF" }}>
      <div className="mx-auto max-w-5xl text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium text-muted-foreground mb-6">
          <span className="relative flex h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
          Starting price from ₦900
        </div>

        <p className="text-sm font-medium mb-4 tracking-wide" style={{ color: "#3B82F6" }}>
          SMS OTP • Email OTP • Rent Numbers • Email
        </p>

        <h1 className="text-4xl md:text-6xl font-bold tracking-tight text-foreground mb-6">
          SMS verification numbers,{" "}
          <span className="text-primary">prepaid in Naira</span>.
        </h1>

        <p className="text-lg md:text-xl text-muted-foreground mb-10 max-w-2xl mx-auto leading-relaxed">
          Buy temporary OTP verification numbers and social media growth services from your prepaid wallet. All pricing
          in Naira.
        </p>

        <div className="flex flex-col sm:flex-row gap-3 justify-center items-center mb-12">
          <Link
            href="/sign-up"
            className={cn(
              buttonVariants({ size: "lg" }),
              "bg-[#2563EB] text-white hover:bg-[#1d4ed8]",
            )}
          >
            Get Started
          </Link>
          <Link
            href="/services"
            className="inline-flex items-center justify-center gap-2 rounded-full border px-8 py-3 text-sm font-medium transition-colors hover:bg-blue-50"
            style={{ borderColor: "#BFDBFE", color: "#2563EB" }}
          >
            Browse services
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 md:gap-6 text-left border border-border rounded-xl bg-muted/50 p-4 md:p-6">
          <div className="flex flex-col gap-2">
            <Phone size={20} weight="regular" className="text-primary" />
            <span className="text-sm font-semibold text-foreground">OTP numbers</span>
            <span className="text-sm text-muted-foreground">WhatsApp, Telegram, Google, and more</span>
          </div>
          <div className="flex flex-col gap-2">
            <Check size={20} weight="regular" className="text-primary" />
            <span className="text-sm font-semibold text-foreground">Naira pricing</span>
            <span className="text-sm text-muted-foreground">All prices in Naira</span>
          </div>
          <div className="flex flex-col gap-2">
            <ShieldCheck size={20} weight="regular" className="text-primary" />
            <span className="text-sm font-semibold text-foreground">Instant refunds</span>
            <span className="text-sm text-muted-foreground">Refunds go straight to your wallet</span>
          </div>
        </div>
      </div>
    </section>
  );
}
