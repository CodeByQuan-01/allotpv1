import { describe, it, expect } from "vitest";
import {
  extractOtpCode,
  parseRentalWebhookEvent,
  expiringLeadHours,
  rentalReminderDue,
} from "../otp/rental-webhook";

/**
 * Phase 4b rental webhook helpers — pure functions, no HTTP, no DB.
 * Covers: OTP extraction regex (rental.sms carries full_sms ONLY),
 * defensive event parsing, and the reminder skip rule (docs/06
 * rental.expiring: skipped when duration < 2× lead time).
 */

// ---------------------------------------------------------------------------
// extractOtpCode
// ---------------------------------------------------------------------------

describe("extractOtpCode (local OTP regex — full_sms only)", () => {
  it("extracts a labeled 6-digit code", () => {
    expect(extractOtpCode("Your verification code is 482910. Do not share.")).toBe("482910");
  });

  it("extracts an OTP-labeled code (case-insensitive)", () => {
    expect(extractOtpCode("OTP: 123456")).toBe("123456");
    expect(extractOtpCode("otp 123456")).toBe("123456");
  });

  it("extracts a PIN code", () => {
    expect(extractOtpCode("Use 4321 as your PIN to sign in")).toBe("4321");
  });

  it("falls back to a bare 4-8 digit run", () => {
    expect(extractOtpCode("123456")).toBe("123456");
    expect(extractOtpCode("Telegram 12345")).toBe("12345");
  });

  it("handles 4-digit and 8-digit codes", () => {
    expect(extractOtpCode("Code: 0042")).toBe("0042");
    expect(extractOtpCode("Code: 12345678")).toBe("12345678");
  });

  it("returns null when there are no digits", () => {
    expect(extractOtpCode("Welcome to our service!")).toBeNull();
  });

  it("returns null for long digit runs (phone numbers / account ids)", () => {
    // A 12-digit run must NOT yield a fabricated 4-8 digit substring.
    expect(extractOtpCode("Call +2348006123456 now")).toBeNull();
    expect(extractOtpCode("Account 123456789012 deactivated")).toBeNull();
  });

  it("returns null for empty/non-string input", () => {
    expect(extractOtpCode("")).toBeNull();
    expect(extractOtpCode(null as unknown as string)).toBeNull();
    expect(extractOtpCode(undefined as unknown as string)).toBeNull();
  });

  it("prefers the labeled code over an earlier unrelated digit run", () => {
    expect(extractOtpCode("Ref 99 your code is 556677")).toBe("556677");
  });
});

// ---------------------------------------------------------------------------
// parseRentalWebhookEvent
// ---------------------------------------------------------------------------

describe("parseRentalWebhookEvent (defensive rental.* parsing)", () => {
  it("parses a rental.sms payload (mock shape)", () => {
    const parsed = parseRentalWebhookEvent({
      event: "rental.sms",
      event_id: "evt_RNT7000_1",
      phonenumber: "+234800670000",
      rental_code: "RNT7000",
      full_sms: "Your code is 482910",
      timestamp: "2026-12-30 12:00:00",
      unix_timestamp: 1798718400,
    });
    expect(parsed).not.toBeNull();
    expect(parsed!.event).toBe("rental.sms");
    if (parsed!.event === "rental.sms") {
      expect(parsed!.rentalCode).toBe("RNT7000");
      expect(parsed!.fullSms).toBe("Your code is 482910");
      expect(parsed!.unixTimestamp).toBe(1798718400);
    }
  });

  it("rejects rental.sms without rental_code or full_sms", () => {
    expect(parseRentalWebhookEvent({ event: "rental.sms", full_sms: "x" })).toBeNull();
    expect(parseRentalWebhookEvent({ event: "rental.sms", rental_code: "R1" })).toBeNull();
  });

  it("parses rental.expiring with hours_left + flags", () => {
    const parsed = parseRentalWebhookEvent({
      event: "rental.expiring",
      event_id: "evt_exp_1",
      rental_code: "RNT7000",
      reminder: "48",
      hours_left: 47,
      expiration_date: "2026-12-31 12:00:00",
      auto_extend: 0,
      balance_too_low: 0,
    });
    expect(parsed!.event).toBe("rental.expiring");
    if (parsed!.event === "rental.expiring") {
      expect(parsed!.hoursLeft).toBe(47);
      expect(parsed!.autoExtend).toBe(false);
      expect(parsed!.balanceTooLow).toBe(false);
      expect(expiringLeadHours(parsed!)).toBe(48);
    }
  });

  it("maps a 24h expiring notice to lead 24", () => {
    const parsed = parseRentalWebhookEvent({
      event: "rental.expiring",
      rental_code: "R1",
      hours_left: 23,
    });
    expect(parsed!.event).toBe("rental.expiring");
    if (parsed!.event === "rental.expiring") {
      expect(expiringLeadHours(parsed!)).toBe(24);
    }
  });

  it("falls back to the reminder marker when hours_left is absent", () => {
    const parsed = parseRentalWebhookEvent({
      event: "rental.expiring",
      rental_code: "R1",
      reminder: "24h",
    });
    if (parsed!.event === "rental.expiring") {
      expect(expiringLeadHours(parsed!)).toBe(24);
    }
  });

  it("parses rental.auto_extend success + failure", () => {
    const ok = parseRentalWebhookEvent({
      event: "rental.auto_extend",
      rental_code: "R1",
      success: 1,
    });
    expect(ok!.event).toBe("rental.auto_extend");
    if (ok!.event === "rental.auto_extend") expect(ok!.success).toBe(true);

    const failed = parseRentalWebhookEvent({
      event: "rental.auto_extend",
      rental_code: "R1",
      success: 0,
      reason: "low_balance",
    });
    if (failed!.event === "rental.auto_extend") {
      expect(failed!.success).toBe(false);
      expect(failed!.reason).toBe("low_balance");
    }
  });

  it("returns null for non-rental or malformed events", () => {
    expect(parseRentalWebhookEvent({ event: "order.code", order_id: "1" })).toBeNull();
    expect(parseRentalWebhookEvent({})).toBeNull();
    expect(parseRentalWebhookEvent(null as unknown as Record<string, unknown>)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// rentalReminderDue — the docs/06 skip rule
// ---------------------------------------------------------------------------

describe("rentalReminderDue (48h/24h reminder skip rule)", () => {
  it("never reminds a 1-day rental for the 48h lead (duration < 2× lead)", () => {
    // 1 day = 24h < 96h (2×48) → skipped entirely, even mid-window.
    expect(rentalReminderDue({ totalDays: 1, hoursUntilExpiry: 20, leadHours: 48 })).toBe(false);
  });

  it("never reminds a 1-day rental for the 24h lead (24h < 48h)", () => {
    expect(rentalReminderDue({ totalDays: 1, hoursUntilExpiry: 10, leadHours: 24 })).toBe(false);
  });

  it("reminds a 2-day rental at the 24h boundary (48h >= 2×24)", () => {
    expect(rentalReminderDue({ totalDays: 2, hoursUntilExpiry: 24, leadHours: 24 })).toBe(true);
    expect(rentalReminderDue({ totalDays: 2, hoursUntilExpiry: 30, leadHours: 24 })).toBe(false);
  });

  it("reminds a 4-day rental inside the 48h window (96h >= 2×48)", () => {
    expect(rentalReminderDue({ totalDays: 4, hoursUntilExpiry: 47, leadHours: 48 })).toBe(true);
    expect(rentalReminderDue({ totalDays: 4, hoursUntilExpiry: 48, leadHours: 48 })).toBe(true); // inclusive
    expect(rentalReminderDue({ totalDays: 4, hoursUntilExpiry: 49, leadHours: 48 })).toBe(false);
  });

  it("does not remind far-from-expiry rentals", () => {
    expect(rentalReminderDue({ totalDays: 30, hoursUntilExpiry: 700, leadHours: 48 })).toBe(false);
    expect(rentalReminderDue({ totalDays: 30, hoursUntilExpiry: 700, leadHours: 24 })).toBe(false);
  });

  it("handles already-past expiry (negative hours) as due", () => {
    expect(rentalReminderDue({ totalDays: 30, hoursUntilExpiry: -1, leadHours: 24 })).toBe(true);
  });

  it("rejects non-integer inputs", () => {
    expect(rentalReminderDue({ totalDays: 2.5, hoursUntilExpiry: 10, leadHours: 24 })).toBe(false);
    expect(rentalReminderDue({ totalDays: 2, hoursUntilExpiry: NaN, leadHours: 24 })).toBe(false);
  });
});