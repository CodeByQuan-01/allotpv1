import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isBlockedCountry } from "@/lib/auth-security";

/**
 * Geo-blocking proxy (SMSPool Article 11 sanctions compliance).
 *
 * Blocks Iran (IR), North Korea (KP), and Myanmar (MM).
 *
 * Reads the visitor's country from whichever platform header is present:
 *  - `x-vercel-ip-country`  → Vercel (current deploy target)
 *  - `cf-ipcountry`         → Cloudflare (Azure VM + Named Tunnel target)
 *
 * NOTE: The PRIMARY control is a platform WAF rule (Cloudflare WAF country block,
 * or Vercel Firewall). This proxy is defense-in-depth at the app layer. When the
 * header is absent (local dev), the request is allowed.
 *
 * Renamed from middleware.ts per Next 16 (the `middleware` file convention is
 * deprecated in favor of `proxy`).
 */
export function proxy(req: NextRequest) {
  const country =
    req.headers.get("x-vercel-ip-country") ||
    req.headers.get("cf-ipcountry");

  if (isBlockedCountry(country)) {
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
