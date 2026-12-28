import { Suspense } from "react";
import { Nav } from "@/components/nav";
import { Hero } from "@/components/hero";
import { Marquee } from "@/components/marquee";
import { ProductsSection } from "@/components/products-section";
import { ServicesSection } from "@/components/services-section";
import { OtpServices } from "@/components/otp-services";
import { SocialMediaGrowth } from "@/components/social-media-growth";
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
        {/* Suspense: iconToSVG uses Math.random(), so this client component is
            streamed at request time instead of being prerendered. */}
        <Suspense fallback={null}>
          <ProductsSection />
        </Suspense>
      </div>

      <ServicesSection />

      <div id="services" className="scroll-mt-24">
        <OtpServices />
      </div>

      <div id="pricing" className="scroll-mt-24">
        <SocialMediaGrowth />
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
