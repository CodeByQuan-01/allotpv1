import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isBlockedCountry } from "@/lib/auth-security";

/**
 * Geo-blocking middleware (SMSPool Article 11 sanctions compliance).
 *
 * Blocks Iran (IR), North Korea (KP), and Myanmar (MM) using the Cloudflare
 * `CF-IPCountry` header, which Cloudflare sets before the request reaches us
 * through the Named Tunnel.
 *
 * NOTE: The PRIMARY control is a Cloudflare WAF rule (Country = IR/KP/MM → Block)
 * configured in the Cloudflare dashboard. This middleware is defense-in-depth at
 * the app layer. In local dev (no Cloudflare), the header is absent → allowed.
 */
export function middleware(req: NextRequest) {
  const cfIpCountry = req.headers.get("cf-ipcountry");

  if (isBlockedCountry(cfIpCountry)) {
    return new NextResponse(
      JSON.stringify({
        error: "Service is not available in your region.",
      }),
      {
        status: 403,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  return NextResponse.next();
}

export const config = {
  // Run on all paths except static assets.
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico, public images
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
