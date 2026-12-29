import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins/admin";
import { twoFactor } from "better-auth/plugins/two-factor";
import { captcha } from "better-auth/plugins/captcha";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db, schema } from "@allotp/db";

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  secret: process.env.BETTER_AUTH_SECRET!,
  // Only these origins may initiate/call auth (CSRF + credential-leak defense).
  // Add the dedicated Name.com domain here at public launch.
  trustedOrigins: [
    "http://localhost:3000",
    "https://allotp.codebyquan.me",
  ],
  // Rate limiting: enabled in ALL environments (default is prod-only).
  // Memory storage is fine for the single Azure VM; move to Redis/secondary
  // storage if we ever run multiple web instances.
  rateLimit: {
    enabled: true,
    window: 60, // seconds
    max: 100, // global default: 100 req/min
    storage: "memory",
    customRules: {
      // Brute-force protection on credential endpoints
      "/sign-in/*": { window: 60, max: 10 },
      "/sign-up/*": { window: 60, max: 5 },
      "/request-password-reset": { window: 60, max: 3 },
      "/two-factor/*": { window: 60, max: 10 },
    },
  },
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
      twoFactor: schema.twoFactor,
      twoFactorBackupCodes: schema.twoFactorBackupCodes,
    },
  }),
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: async ({ user, url, token }) => {
      // Dev: log the reset URL to the server console.
      // Better Auth builds `<BETTER_AUTH_URL>/reset-password/<token>` — the
      // frontend page /reset-password/[token] expects the token in the URL path.
      // Wire up Mailpit SMTP (localhost:1025) or a real provider before launch.
      console.log("\n[Better Auth] Password reset:\n", {
        to: user.email,
        token,
        url,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    expiresIn: 60 * 60 * 1000, // 1 hour
    sendVerificationEmail: async ({ user, url, token }) => {
      // Dev: log the verification URL to the server console.
      // Wire up Mailpit SMTP (localhost:1025) or a real provider before launch.
      console.log("\n[Better Auth] Email verification:\n", {
        to: user.email,
        token,
        url,
      });
    },
  },
  // Google OAuth — enabled ONLY when both credentials are present, so it turns
  // on cleanly at launch with zero refactor (docs §5). Google vouches for the
  // email, so Google sign-ups are treated as email-verified (satisfies the
  // emailVerified gate for deposits/orders without a separate verify email).
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      enabled: Boolean(
        process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
      ),
      disableSignUpEmailVerification: true,
    },
  },
  plugins: [
    admin({
      defaultRole: "user",
    }),
    // 2FA is STAFF-ONLY. Regular customers (role = "user") have NO 2FA — the
    // management endpoints are blocked for them at the API route layer
    // (app/api/auth/[...all]/route.ts). This plugin is MANDATORY only for
    // Overwatch admins (role ∈ support/finance/owner), enforced by
    // requireOverwatch() on every /overwatch/* page + API route. Sign-in
    // VERIFICATION endpoints stay open so the admin 2FA login flow works.
    twoFactor({
      issuer: "AllOTP",
      // Recovery/backup codes for Overwatch staff — stored ENCRYPTED (docs §5:
      // "encrypted backup recovery codes for Overwatch 2FA"). 10 codes, 10 chars.
      backupCodeOptions: {
        amount: 10,
        length: 10,
        storeBackupCodes: "encrypted",
      },
    }),
    captcha({
      provider: "cloudflare-turnstile",
      secretKey: process.env.TURNSTILE_SECRET_KEY!,
    }),
  ],
});

export type Session = typeof auth.$Infer.Session;
