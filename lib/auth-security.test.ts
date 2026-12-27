import { describe, it, expect } from "vitest";
import {
  isOverwatchRole,
  isTwoFactorManagementPath,
  evaluateOverwatchGate,
  isBlockedCountry,
  OVERWATCH_ROLES,
} from "./auth-security";

describe("Overwatch role gate", () => {
  it("recognizes support/finance/owner as Overwatch roles", () => {
    expect(isOverwatchRole("support")).toBe(true);
    expect(isOverwatchRole("finance")).toBe(true);
    expect(isOverwatchRole("owner")).toBe(true);
  });

  it("rejects regular users and unknown roles", () => {
    expect(isOverwatchRole("user")).toBe(false);
    expect(isOverwatchRole("admin")).toBe(false); // "admin" is NOT an Overwatch role
    expect(isOverwatchRole("")).toBe(false);
    expect(isOverwatchRole(null)).toBe(false);
    expect(isOverwatchRole(undefined)).toBe(false);
    expect(isOverwatchRole(123)).toBe(false);
  });

  it("has exactly the three expected roles", () => {
    expect(OVERWATCH_ROLES).toEqual(["support", "finance", "owner"]);
  });
});

describe("2FA management path blocking", () => {
  it("blocks 2FA management endpoints", () => {
    expect(isTwoFactorManagementPath("/api/auth/two-factor/enable")).toBe(true);
    expect(isTwoFactorManagementPath("/api/auth/two-factor/disable")).toBe(true);
    expect(isTwoFactorManagementPath("/api/auth/two-factor/generate-backup-codes")).toBe(true);
    expect(isTwoFactorManagementPath("/api/auth/two-factor/get-totp-uri")).toBe(true);
  });

  it("does NOT block sign-in verification endpoints (admin 2FA login must work)", () => {
    expect(isTwoFactorManagementPath("/api/auth/two-factor/verify-totp")).toBe(false);
    expect(isTwoFactorManagementPath("/api/auth/two-factor/verify-otp")).toBe(false);
    expect(isTwoFactorManagementPath("/api/auth/two-factor/verify-backup-code")).toBe(false);
    expect(isTwoFactorManagementPath("/api/auth/two-factor/send-otp")).toBe(false);
  });

  it("does NOT block non-2FA auth endpoints", () => {
    expect(isTwoFactorManagementPath("/api/auth/sign-in/email")).toBe(false);
    expect(isTwoFactorManagementPath("/api/auth/sign-up/email")).toBe(false);
    expect(isTwoFactorManagementPath("/api/auth/get-session")).toBe(false);
  });
});

describe("Overwatch gate evaluation (role + 2FA required)", () => {
  it("rejects unauthenticated", () => {
    const r = evaluateOverwatchGate(null);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(401);
  });

  it("rejects a regular user even if 2FA enabled", () => {
    const r = evaluateOverwatchGate({ id: "u1", role: "user", twoFactorEnabled: true });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(403);
  });

  it("rejects an Overwatch role WITHOUT 2FA enabled", () => {
    const r = evaluateOverwatchGate({ id: "a1", role: "owner", twoFactorEnabled: false });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(403);
    expect(r.reason).toMatch(/two-factor/i);
  });

  it("rejects an Overwatch role with 2FA undefined", () => {
    const r = evaluateOverwatchGate({ id: "a1", role: "finance" });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(403);
  });

  it("allows an Overwatch role WITH 2FA enabled", () => {
    const r = evaluateOverwatchGate({ id: "a1", role: "support", twoFactorEnabled: true });
    expect(r.ok).toBe(true);
    expect(r.userId).toBe("a1");
  });
});

describe("Geo-blocking (SMSPool Article 11)", () => {
  it("blocks Iran, North Korea, Myanmar", () => {
    expect(isBlockedCountry("IR")).toBe(true);
    expect(isBlockedCountry("KP")).toBe(true);
    expect(isBlockedCountry("MM")).toBe(true);
  });

  it("is case-insensitive", () => {
    expect(isBlockedCountry("ir")).toBe(true);
    expect(isBlockedCountry("Mm")).toBe(true);
  });

  it("allows other countries", () => {
    expect(isBlockedCountry("NG")).toBe(false);
    expect(isBlockedCountry("US")).toBe(false);
    expect(isBlockedCountry("GB")).toBe(false);
  });

  it("allows when header is absent (local dev, no Cloudflare)", () => {
    expect(isBlockedCountry(null)).toBe(false);
    expect(isBlockedCountry(undefined)).toBe(false);
    expect(isBlockedCountry("")).toBe(false);
  });
});
