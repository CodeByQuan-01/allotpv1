import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { cn } from "@/lib/utils";
import { SmoothScroll } from "@/components/smooth-scroll";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "AllOTP — Prepaid OTP & SMS Verification Wallet",
  description:
    "Buy temporary SMS verification numbers and social media growth services with your prepaid Naira wallet. Nigerian customers, naira pricing.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={cn("h-full", "antialiased", inter.variable, jetbrainsMono.variable)}>
      <body className={cn("min-h-full flex flex-col", inter.variable, jetbrainsMono.variable)}>
        <SmoothScroll>{children}</SmoothScroll>
      </body>
    </html>
  );
}
