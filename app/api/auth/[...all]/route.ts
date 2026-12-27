import { auth } from "@/lib/auth";
import { toNextJsHandler } from "better-auth/next-js";
import { NextResponse } from "next/server";
import {
  isTwoFactorManagementPath,
  isOverwatchRole,
} from "@/lib/auth-security";

const base = toNextJsHandler(auth);

/**
 * Block 2FA MANAGEMENT endpoints for regular customers.
 *
 * 2FA is mandatory only for Overwatch staff (support/finance/owner). Customers
 * (role = "user") must not be able to enable/manage two-factor. Sign-in
 * VERIFICATION endpoints are not blocked (see lib/auth-security.ts) so the
 * admin 2FA sign-in flow keeps working.
 */
async function guard(req: Request): Promise<NextResponse | null> {
  const { pathname } = new URL(req.url);
  if (!isTwoFactorManagementPath(pathname)) return null;

  const session = await auth.api.getSession({ headers: req.headers });
  if (!isOverwatchRole(session?.user?.role)) {
    return NextResponse.json(
      { error: "Two-factor authentication is only available for Overwatch staff." },
      { status: 403 },
    );
  }
  return null;
}

async function handle(
  req: Request,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
): Promise<Response> {
  const blocked = await guard(req);
  if (blocked) return blocked;
  return base[method](req);
}

export function GET(req: Request) {
  return handle(req, "GET");
}
export function POST(req: Request) {
  return handle(req, "POST");
}
export function PUT(req: Request) {
  return handle(req, "PUT");
}
export function PATCH(req: Request) {
  return handle(req, "PATCH");
}
export function DELETE(req: Request) {
  return handle(req, "DELETE");
}
