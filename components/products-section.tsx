"use client";

import { Geist } from "next/font/google";
import { icons as logos } from "@iconify-json/logos";
import { getIconData, iconToSVG, replaceIDs } from "@iconify/utils";
import { ArrowRightIcon, EnvelopeSimpleIcon } from "@phosphor-icons/react/dist/ssr";

const geist = Geist({ subsets: ["latin", "latin-ext"] });

function Logo({ name, className = "size-6" }: { name: string; className?: string }) {
  if (name === "mail") return <EnvelopeSimpleIcon className={`${className} text-[#0F172A]`} />;
  const data = getIconData(logos, name);
  if (!data) return null;
  const { attributes, body } = iconToSVG(data);
  return <svg viewBox={attributes.viewBox} className={className} aria-hidden dangerouslySetInnerHTML={{ __html: replaceIDs(body) }} />;
}

const bands = [
  {
    id: "numbers", title: "Numbers", cta: "Find your app",
    text: "A real phone number for the app you are signing up to. The code shows on your screen.",
    note: "700+ apps in 195 countries. From ₦300.",
    shell: "bg-[#2563EB] text-white", tile: "bg-white text-[#0F172A]", button: "bg-white text-[#2563EB]",
    items: [["whatsapp-icon", "WhatsApp", "₦600", "from"], ["telegram", "Telegram", "₦400", "from"], ["instagram-icon", "Instagram + Threads", "₦300", "from"]],
  },
  {
    id: "boost", title: "Boost", cta: "See Boost",
    text: "Followers, likes and views for your pages. We only need your link, never your password.",
    note: "", platforms: ["instagram-icon", "tiktok-icon", "facebook", "youtube-icon", "x", "telegram", "threads-icon"],
    shell: "bg-[#0F172A] text-white", tile: "bg-white text-[#0F172A]", button: "bg-[#2563EB] text-white",
    items: [["instagram-icon", "Instagram followers", "₦5,000", "per 1,000"], ["tiktok-icon", "TikTok likes", "₦6,000", "per 1,000"], ["youtube-icon", "YouTube views", "₦1,750", "per 1,000"]],
  },
  {
    id: "emails", title: "Emails", cta: "Get an email",
    text: "A fresh inbox for any site that sends its code by email. The code shows on your screen.",
    note: "Any site: type the one you need. Full refund if you cancel before it lands.",
    shell: "bg-[#DBEAFE] text-[#0F172A] ring-1 ring-[#BFDBFE]", tile: "bg-white text-[#0F172A]", button: "bg-[#2563EB] text-white",
    items: [["mail", "Standard inbox", "₦80", "from"], ["microsoft-icon", "Outlook / Hotmail", "₦80", "from"], ["google-gmail", "Gmail, iCloud, Yandex", "Costs more", ""]],
  },
];

export function ProductsSection() {
  return (
    <section className={`${geist.className} bg-white px-5 py-16 text-[#0F172A] sm:px-8`}>
      <div className="mx-auto max-w-[1120px]">
        <h2 className="max-w-[12ch] text-5xl font-extrabold leading-[0.95] tracking-tighter sm:text-7xl">Everything AllOTP sells</h2>
        <p className="mt-5 text-lg text-[#0F172A]/70">Fund your wallet once and spend it on any of them.</p>

        <div className="mt-12 space-y-4">
          {bands.map((b) => (
            <article key={b.id} className={`grid gap-8 rounded-[32px] p-6 sm:p-10 lg:grid-cols-[1fr_1.35fr] ${b.shell}`}>
              <div className="flex flex-col items-start">
                <h3 className="text-5xl font-extrabold tracking-tighter sm:text-6xl">{b.title}</h3>
                <p className="mt-4 max-w-[40ch]">{b.text}</p>
                {b.note && <p className="mt-4 max-w-[40ch] text-sm font-bold">{b.note}</p>}
                {b.platforms && (
                  <div className="mt-5 flex flex-wrap gap-2">
                    {b.platforms.map((p) => (
                      <span key={p} className="grid size-9 place-items-center rounded-full bg-white text-black"><Logo name={p} className="size-5" /></span>
                    ))}
                  </div>
                )}
                <div className="mt-auto pt-8">
                  <a href={`#${b.id}`} className={`inline-flex h-12 items-center gap-2 rounded-full px-6 text-sm font-bold transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current ${b.button}`}>
                    {b.cta} <ArrowRightIcon weight="bold" className="size-4" aria-hidden />
                  </a>
                </div>
              </div>

              <ul className="grid gap-3 sm:grid-cols-3">
                {b.items.map(([logo, name, price, unit]) => (
                  <li key={name} className={`flex min-h-44 flex-col justify-between gap-6 rounded-2xl p-5 ${b.tile}`}>
                    <Logo name={logo} className="size-10" />
                    <div>
                      <p className="text-sm text-[#0F172A]/70">{name}</p>
                      {unit === "from" && <p className="mt-2 text-xs">from</p>}
                      <p className="text-3xl font-extrabold tracking-tight tabular-nums">{price}</p>
                      {unit === "per 1,000" && <p className="text-xs">{unit}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
