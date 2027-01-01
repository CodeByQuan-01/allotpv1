import Link from "next/link";
import { Geist } from "next/font/google";
import {
  ArrowRightIcon,
  DeviceMobileIcon,
  GoogleLogoIcon,
  InstagramLogoIcon,
  OpenAiLogoIcon,
  TelegramLogoIcon,
  TiktokLogoIcon,
  TrendUpIcon,
  WhatsappLogoIcon,
} from "@phosphor-icons/react/dist/ssr";
import { getOtpCatalog } from "@/lib/catalog-otp";
import { getSmmCatalog } from "@/lib/catalog-smm";
import type { OtpCatalogItem, SmmCatalogItem } from "@/lib/catalog-types";
import { formatKobo } from "@/lib/format";

const geist = Geist({ subsets: ["latin", "latin-ext"] });

/**
 * Landing "everything we sell" overview. Server-rendered from the SAME live
 * catalogs that power `/services`, `/smm`, and the order APIs, so the "from"
 * prices and sample tiles are real — never invented. Only the two product
 * lines that actually exist (OTP numbers, SMM growth) are shown; CTAs link to
 * the real purchase pages.
 */
export async function ProductsSection() {
  const [otpItems, smmItems] = await Promise.all([
    getOtpCatalog().catch(() => [] as OtpCatalogItem[]),
    getSmmCatalog()
      .then((catalog) => catalog.items)
      .catch(() => [] as SmmCatalogItem[]),
  ]);

  const otpFrom = minKobo(otpItems.map((item) => item.priceKobo));
  const smmFrom = minKobo(
    smmItems
      .filter((item) => item.orderable)
      .map((item) => item.priceAtMinKobo),
  );

  return (
    <section
      className={`${geist.className} bg-white px-5 py-16 text-[#0F172A] sm:px-8`}
    >
      <div className="mx-auto max-w-[1120px]">
        <h2 className="max-w-[12ch] text-5xl font-extrabold leading-[0.95] tracking-tighter sm:text-7xl">
          Everything AllOTP sells
        </h2>
        <p className="mt-5 text-lg text-[#0F172A]/70">
          Fund your wallet once and spend it on any of them.
        </p>

        <div className="mt-12 space-y-4">
          {/* Numbers (OTP) */}
          <article className="grid gap-8 rounded-[32px] bg-[#2563EB] p-6 text-white sm:p-10 lg:grid-cols-[1fr_1.35fr]">
            <div className="flex flex-col items-start">
              <h3 className="text-5xl font-extrabold tracking-tighter sm:text-6xl">
                Numbers
              </h3>
              <p className="mt-4 max-w-[40ch]">
                A real phone number for the app you are signing up to. The code
                shows on your Orders page the moment the SMS arrives.
              </p>
              <p className="mt-4 max-w-[40ch] text-sm font-bold">
                {otpFrom !== null
                  ? `From ${formatKobo(otpFrom)} per number. Auto-refunded if no code arrives.`
                  : "Pay from your naira wallet. Auto-refunded if no code arrives."}
              </p>
              <div className="mt-auto pt-8">
                <Link
                  href="/services"
                  className="inline-flex h-12 items-center gap-2 rounded-full bg-white px-6 text-sm font-bold text-[#2563EB] transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
                >
                  Find your app{" "}
                  <ArrowRightIcon
                    weight="bold"
                    className="size-4"
                    aria-hidden
                  />
                </Link>
              </div>
            </div>

            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {otpItems.slice(0, 4).map((item) => (
                <li
                  key={item.serviceKey}
                  className="flex min-h-44 flex-col justify-between gap-6 rounded-2xl bg-white p-5 text-[#0F172A]"
                >
                  <OtpBrandMark serviceKey={item.serviceKey} />
                  <div>
                    <p className="truncate text-sm text-[#0F172A]/70">
                      {item.displayName}
                    </p>
                    {item.priceKobo !== null ? (
                      <>
                        <p className="mt-2 text-xs">from</p>
                        <p className="text-3xl font-extrabold tracking-tight tabular-nums">
                          {formatKobo(item.priceKobo)}
                        </p>
                      </>
                    ) : (
                      <p className="mt-2 text-sm font-medium text-[#0F172A]/50">
                        Unavailable
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </article>

          {/* Boost (SMM) */}
          <article className="grid gap-8 rounded-[32px] bg-[#0F172A] p-6 text-white sm:p-10 lg:grid-cols-[1fr_1.35fr]">
            <div className="flex flex-col items-start">
              <h3 className="text-5xl font-extrabold tracking-tighter sm:text-6xl">
                Boost
              </h3>
              <p className="mt-4 max-w-[40ch]">
                Followers, likes and views for your pages. We only need your
                link, never your password.
              </p>
              <p className="mt-4 max-w-[40ch] text-sm font-bold">
                {smmFrom !== null
                  ? `From ${formatKobo(smmFrom)} — refunded automatically on partial delivery.`
                  : "Paid from your naira wallet. Refunded on partial delivery."}
              </p>
              <div className="mt-auto pt-8">
                <Link
                  href="/smm"
                  className="inline-flex h-12 items-center gap-2 rounded-full bg-[#2563EB] px-6 text-sm font-bold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
                >
                  See Boost{" "}
                  <ArrowRightIcon
                    weight="bold"
                    className="size-4"
                    aria-hidden
                  />
                </Link>
              </div>
            </div>

            <ul className="grid gap-3 sm:grid-cols-3">
              {smmItems.slice(0, 3).map((item) => (
                <li
                  key={item.id}
                  className="flex min-h-44 flex-col justify-between gap-6 rounded-2xl bg-white p-5 text-[#0F172A]"
                >
                  <SmmBrandMark metric={item.metric} />
                  <div>
                    <p className="truncate text-sm text-[#0F172A]/70">
                      {item.serviceName}
                    </p>
                    {item.orderable && item.priceAtMinKobo !== null ? (
                      <>
                        <p className="mt-2 text-xs">from</p>
                        <p className="text-3xl font-extrabold tracking-tight tabular-nums">
                          {formatKobo(item.priceAtMinKobo)}
                        </p>
                        <p className="text-xs text-[#0F172A]/60">
                          {item.minQuantity.toLocaleString("en-NG")} units
                        </p>
                      </>
                    ) : (
                      <p className="mt-2 text-sm font-medium text-[#0F172A]/50">
                        Unavailable
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </article>
        </div>
      </div>
    </section>
  );
}

/** Smallest non-null kobo amount, or null. BigInt-safe (no floats). */
function minKobo(values: (string | null)[]): string | null {
  let min: bigint | null = null;
  for (const value of values) {
    if (value === null) continue;
    let parsed: bigint;
    try {
      parsed = BigInt(value);
    } catch {
      continue;
    }
    if (min === null || parsed < min) min = parsed;
  }
  return min === null ? null : min.toString();
}

function OtpBrandMark({ serviceKey }: { serviceKey: string }) {
  const tile =
    "flex size-10 items-center justify-center overflow-hidden rounded-xl text-white";
  switch (serviceKey) {
    case "whatsapp":
      return (
        <span className={`${tile} bg-[#25D366]`} aria-hidden="true">
          <WhatsappLogoIcon size={22} weight="fill" />
        </span>
      );
    case "telegram":
      return (
        <span className={`${tile} bg-[#26A5E4]`} aria-hidden="true">
          <TelegramLogoIcon size={22} weight="fill" />
        </span>
      );
    case "google":
      return (
        <span className={`${tile} bg-[#4285F4]`} aria-hidden="true">
          <GoogleLogoIcon size={22} weight="fill" />
        </span>
      );
    case "chatgpt":
      return (
        <span className={`${tile} bg-[#10A37F]`} aria-hidden="true">
          <OpenAiLogoIcon size={22} weight="fill" />
        </span>
      );
    default:
      return (
        <span className={`${tile} bg-[#2563EB]`} aria-hidden="true">
          <DeviceMobileIcon size={22} weight="duotone" />
        </span>
      );
  }
}

function SmmBrandMark({ metric }: { metric: string }) {
  const tile =
    "flex size-10 items-center justify-center overflow-hidden rounded-xl text-white";
  if (metric.startsWith("instagram")) {
    return (
      <span
        className={`${tile} bg-[linear-gradient(45deg,#F58529,#DD2A7B,#8134AF,#515BD4)]`}
        aria-hidden="true"
      >
        <InstagramLogoIcon size={22} weight="fill" />
      </span>
    );
  }
  if (metric.startsWith("tiktok")) {
    return (
      <span className={`${tile} bg-black`} aria-hidden="true">
        <TiktokLogoIcon size={22} weight="fill" />
      </span>
    );
  }
  return (
    <span className={`${tile} bg-[#2563EB]`} aria-hidden="true">
      <TrendUpIcon size={22} weight="duotone" />
    </span>
  );
}

/** Landing skeleton shown while the request-time catalogs stream in. */
export function ProductsSectionSkeleton() {
  return (
    <div className={`${geist.className} bg-white px-5 py-16 sm:px-8`}>
      <div className="mx-auto max-w-[1120px]">
        <div className="h-16 w-2/3 animate-pulse rounded-2xl bg-slate-100 motion-reduce:animate-none" />
        <div className="mt-12 space-y-4">
          {Array.from({ length: 2 }).map((_, i) => (
            <div
              key={i}
              className="h-72 animate-pulse rounded-[32px] bg-slate-100 motion-reduce:animate-none"
            />
          ))}
        </div>
      </div>
    </div>
  );
}