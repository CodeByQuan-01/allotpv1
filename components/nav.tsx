"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Hamburger, X } from "@phosphor-icons/react";
import { authClient } from "@/lib/auth-client";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const links = [
  { href: "/services", label: "OTP Services" },
  { href: "/smm", label: "SMM Growth" },
  { href: "/orders", label: "Orders" },
  { href: "#how-it-works", label: "How It Works" },
  { href: "#about", label: "About" },
  { href: "#faq", label: "FAQ" },
];

export function Nav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 20);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Session-aware CTA: signed-in visitors get Dashboard/Account instead of
  // Log In/Get Started. Renders signed-out first, then swaps once the
  // cookie session resolves.
  useEffect(() => {
    let active = true;
    authClient.getSession().then(({ data }) => {
      if (active && data?.user) setSignedIn(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const scrollToSection = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    e.preventDefault();
    const target = document.querySelector(href);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    setOpen(false);
  };

  return (
    <nav
      className={`fixed z-50 transition-all duration-300 ${
        scrolled
          ? "top-2 left-2 right-2 md:top-4 md:left-4 md:right-4 rounded-xl md:rounded-2xl border border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 shadow-sm"
          : "top-0 left-0 right-0 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80"
      }`}
    >
      <div className={`flex items-center justify-between px-3 md:px-4 ${scrolled ? "py-2 md:py-2.5" : "py-2.5 md:py-3"}`}>
        <Link href="/" className="flex items-center gap-2">
          <svg viewBox="0 0 64 64" fill="currentColor" className="shrink-0 size-8" aria-hidden="true" focusable="false">
            <path d="M14.76 35.04 L24.95 12.2 L30.96 30.71 L29.02 35.04Z M11.47 42.4 L14.06 36.6 L28.32 36.6 L25.73 42.4Z M6.24 54.08 L10.77 43.96 L25.03 43.96 L20.5 54.08Z M26 9.92 L38 9.92 L57.76 54.08 L43.5 54.08 L38.27 42.4 L27.53 42.4 L30.12 36.6 L35.68 36.6 L32 28.38Z" />
          </svg>
          <span className="font-sans font-bold text-lg tracking-tight">AllOTP</span>
        </Link>

        <div className="hidden md:flex items-center gap-5 lg:gap-6">
          {links.map((link) =>
            link.href.startsWith("#") ? (
              <a
                key={link.href}
                href={link.href}
                onClick={(e) => scrollToSection(e, link.href)}
                className="text-sm font-medium text-foreground hover:text-primary transition-colors"
              >
                {link.label}
              </a>
            ) : (
              <Link
                key={link.href}
                href={link.href}
                className="text-sm font-medium text-foreground hover:text-primary transition-colors"
              >
                {link.label}
              </Link>
            ),
          )}
          {signedIn ? (
            <>
              <Link
                href="/account"
                className={cn(buttonVariants({ variant: "ghost" }), "text-[#2563EB]")}
              >
                Account
              </Link>
              <Link
                href="/dashboard"
                className={cn(buttonVariants(), "bg-[#2563EB] text-white hover:bg-[#1d4ed8]")}
              >
                Dashboard
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/sign-in"
                className={cn(buttonVariants({ variant: "ghost" }), "text-[#2563EB]")}
              >
                Log In
              </Link>
              <Link
                href="/sign-up"
                className={cn(buttonVariants(), "bg-[#2563EB] text-white hover:bg-[#1d4ed8]")}
              >
                Get Started
              </Link>
            </>
          )}
        </div>

        <button
          onClick={() => setOpen((prev) => !prev)}
          className="md:hidden inline-flex items-center justify-center p-2 text-foreground hover:text-primary transition-colors"
          aria-label="Open menu"
        >
          {open ? <X size={20} weight="regular" /> : <Hamburger size={20} weight="regular" />}
        </button>
      </div>

      {open && (
        <div className="md:hidden border-t border-border bg-background">
          <div className="grid gap-1 px-3 md:px-4 py-3 md:py-4">
            {links.map((link) =>
              link.href.startsWith("#") ? (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={(e) => scrollToSection(e, link.href)}
                  className="flex items-center justify-between px-2.5 md:px-3 py-2 md:py-2.5 text-sm font-medium text-foreground hover:bg-muted hover:text-primary transition-colors"
                >
                  {link.label}
                </a>
              ) : (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setOpen(false)}
                  className="flex items-center justify-between px-2.5 md:px-3 py-2 md:py-2.5 text-sm font-medium text-foreground hover:bg-muted hover:text-primary transition-colors"
                >
                  {link.label}
                </Link>
              ),
            )}
            {signedIn ? (
              <>
                <Link
                  href="/account"
                  className={cn(buttonVariants({ variant: "ghost" }), "w-full text-[#2563EB]")}
                  onClick={() => setOpen(false)}
                >
                  Account
                </Link>
                <Link
                  href="/dashboard"
                  className={cn(buttonVariants(), "w-full mt-1 bg-[#2563EB] text-white hover:bg-[#1d4ed8]")}
                  onClick={() => setOpen(false)}
                >
                  Dashboard
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/sign-in"
                  className={cn(buttonVariants({ variant: "ghost" }), "w-full text-[#2563EB]")}
                  onClick={() => setOpen(false)}
                >
                  Log In
                </Link>
                <Link
                  href="/sign-up"
                  className={cn(buttonVariants(), "w-full mt-1 bg-[#2563EB] text-white hover:bg-[#1d4ed8]")}
                  onClick={() => setOpen(false)}
                >
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
