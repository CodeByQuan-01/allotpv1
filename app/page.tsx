import { Suspense } from "react";
import { Nav } from "@/components/nav";
import { Hero } from "@/components/hero";
import { Marquee } from "@/components/marquee";
import {
  ProductsSection,
  ProductsSectionSkeleton,
} from "@/components/products-section";
import { ServicesSection } from "@/components/services-section";
import {
  OtpServices,
  OtpServicesSkeleton,
} from "@/components/otp-services";
import {
  SocialMediaGrowth,
  SocialMediaGrowthSkeleton,
} from "@/components/social-media-growth";
import { HowItWorks } from "@/components/how-it-works";
import { AllotpFaq } from "@/components/faq";
import { AllotpFooter } from "@/components/footer";

export default function Home() {
  return (
    <main className="flex-1 pt-16">
      <Nav />

      <Hero />

      <Marquee />

      <div id="about" className="scroll-mt-24">
        {/* Cache Components: ProductsSection() calls connection() (live OTP +
            SMM catalogs), so it streams at request time while the shell above
            prerenders. */}
        <Suspense fallback={<ProductsSectionSkeleton />}>
          <ProductsSection />
        </Suspense>
      </div>

      <ServicesSection />

      <div id="services" className="scroll-mt-24">
        {/* Cache Components: OtpServices() calls connection() (live catalog +
            pricing), so it streams at request time while the shell above
            prerenders. */}
        <Suspense fallback={<OtpServicesSkeleton />}>
          <OtpServices />
        </Suspense>
      </div>

      <div id="pricing" className="scroll-mt-24">
        {/* Cache Components: SocialMediaGrowth() calls connection() (live SMM
            catalog + pricing), so it streams at request time. */}
        <Suspense fallback={<SocialMediaGrowthSkeleton />}>
          <SocialMediaGrowth />
        </Suspense>
      </div>

      <div id="how-it-works" className="scroll-mt-24">
        <HowItWorks />
      </div>

      <div id="faq" className="scroll-mt-24">
        <AllotpFaq />
      </div>

      {/* Suspense: footer reads new Date() (current year) at render — streamed,
          not prerendered. */}
      <Suspense fallback={null}>
        <AllotpFooter />
      </Suspense>
    </main>
  );
}