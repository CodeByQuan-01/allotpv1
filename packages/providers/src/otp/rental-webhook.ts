/**
 * Rental webhook helpers (Phase 4b — docs/05 §"Incoming SMS Webhooks").
 *
 * Pure helpers shared by the SMSPool webhook route, the poll-rentals worker,
 * and their tests:
 * - extractOtpCode(): rental.sms carries `full_sms` ONLY (no pre-extracted
 *   code field) — run the OTP regex locally to surface a copyable code chip.
 * - parseRentalWebhookEvent(): defensive parsing of the three rental.* events
 *   (never assume a shape; every field is optional/tolerant).
 * - rentalReminderDue(): rental.expiring fires once at 48h and once at 24h
 *   before expiry and is SKIPPED when the rental duration < 2× the lead time
 *   (docs/06 §rental.expiring). The worker re-fires missed reminders with the
 *   same rule.
 */

// ---------------------------------------------------------------------------
// OTP extraction (pure)
// ---------------------------------------------------------------------------

/**
 * Labeled patterns first ("Your code is 123456", "OTP: 4321", "PIN 4321"),
 * then a bare 4–8 digit run as fallback. Digit runs longer than 8 (phone
 * numbers, account ids) never match — \b anchors reject them, so we return
 * null rather than extract garbage.
 */
const LABELED_OTP_PATTERNS: RegExp[] = [
  /(?:verification|security|one[- ]time|access)?\s*(?:code|otp|passcode|pin)\D{0,20}?(\d{4,8})\b/i,
];

const BARE_OTP_PATTERN = /\b(\d{4,8})\b/;

/**
 * Extract a copyable OTP code from raw SMS text. Returns null when no
 * plausible code exists (never fabricate one).
 */
export function extractOtpCode(fullSms: string): string | null {
  if (typeof fullSms !== "string" || fullSms.length === 0) return null;

  for (const pattern of LABELED_OTP_PATTERNS) {
    const match = fullSms.match(pattern);
    if (match?.[1]) return match[1];
  }

  const bare = fullSms.match(BARE_OTP_PATTERN);
  return bare?.[1] ?? null;
}

// ---------------------------------------------------------------------------
// Webhook event parsing (pure, defensive)
// ---------------------------------------------------------------------------

export interface RentalSmsEventData {
  event: "rental.sms";
  eventId: string;
  phoneNumber: string;
  rentalCode: string;
  /** Raw SMS body — the ONLY content field (no pre-extracted code). */
  fullSms: string;
  /** Vendor datetime string as sent. */
  timestamp: string;
  /** Unix seconds when present; null otherwise. */
  unixTimestamp: number | null;
}

export interface RentalExpiringEventData {
  event: "rental.expiring";
  eventId: string;
  rentalCode: string;
  /** Lead time in hours as sent (48 or 24); null when unparseable. */
  hoursLeft: number | null;
  /** Reminder marker as sent ("48"/"24"/"48h"/...); null when absent. */
  reminder: string | null;
  expirationDate: string;
  autoExtend: boolean;
  balanceTooLow: boolean;
}

export interface RentalAutoExtendEventData {
  event: "rental.auto_extend";
  eventId: string;
  rentalCode: string;
  /** success === 1 → extension happened; 0 → failed (e.g. reason low_balance). */
  success: boolean;
  reason: string | null;
}

export type RentalWebhookEventData =
  | RentalSmsEventData
  | RentalExpiringEventData
  | RentalAutoExtendEventData;

function asString(value: unknown): string {
  return value === undefined || value === null ? "" : String(value);
}

function asNullableInt(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

/**
 * Parse a raw webhook body into a typed rental.* event, or null when the
 * event is not a rental event / missing its core fields. Never throws.
 *
 * NOTE: `eventId` is NOT parsed here — the route enforces the
 * X-SMSPool-Event-Id header (missing event id → 400, fail closed).
 */
export function parseRentalWebhookEvent(
  body: Record<string, unknown>,
): RentalWebhookEventData | null {
  if (!body || typeof body !== "object") return null;
  const event = asString(body.event);

  if (event === "rental.sms") {
    const rentalCode = asString(body.rental_code);
    const fullSms = asString(body.full_sms);
    if (!rentalCode || !fullSms) return null;
    return {
      event,
      eventId: asString(body.event_id),
      phoneNumber: asString(body.phonenumber),
      rentalCode,
      fullSms,
      timestamp: asString(body.timestamp),
      unixTimestamp: asNullableInt(body.unix_timestamp),
    };
  }

  if (event === "rental.expiring") {
    const rentalCode = asString(body.rental_code);
    if (!rentalCode) return null;
    return {
      event,
      eventId: asString(body.event_id),
      rentalCode,
      hoursLeft: asNullableInt(body.hours_left),
      reminder: body.reminder === undefined || body.reminder === null
        ? null
        : asString(body.reminder),
      expirationDate: asString(body.expiration_date),
      autoExtend: body.auto_extend === 1 || body.auto_extend === "1" || body.auto_extend === true,
      balanceTooLow:
        body.balance_too_low === 1 ||
        body.balance_too_low === "1" ||
        body.balance_too_low === true,
    };
  }

  if (event === "rental.auto_extend") {
    const rentalCode = asString(body.rental_code);
    if (!rentalCode) return null;
    return {
      event,
      eventId: asString(body.event_id),
      rentalCode,
      success: body.success === 1 || body.success === "1",
      reason: body.reason === undefined || body.reason === null ? null : asString(body.reason),
    };
  }

  return null;
}

/**
 * Which reminder lead time (if any) a rental.expiring notification refers
 * to: 48 or 24. Prefers `hours_left`, falls back to the `reminder` marker.
 * Returns null when neither is parseable.
 */
export function expiringLeadHours(data: RentalExpiringEventData): number | null {
  if (data.hoursLeft !== null) {
    if (data.hoursLeft >= 36) return 48;
    if (data.hoursLeft > 0 && data.hoursLeft < 36) return 24;
  }
  const marker = (data.reminder ?? "").toLowerCase();
  if (marker.includes("48")) return 48;
  if (marker.includes("24")) return 24;
  return null;
}

// ---------------------------------------------------------------------------
// Reminder due-logic (pure — shared by webhook + worker)
// ---------------------------------------------------------------------------

/**
 * Whether a 48h/24h renewal reminder should fire for a rental.
 *
 * docs/06 §rental.expiring: fired once at 48h and once at 24h before expiry;
 * SKIPPED when the rental duration < 2× the lead time (a 1-day rental has no
 * 48h lead window at all, and upstream skips it too).
 *
 * @param totalDays       purchased days + extended days (integer)
 * @param hoursUntilExpiry remaining hours (integer; may be negative)
 * @param leadHours       48 or 24
 */
export function rentalReminderDue(opts: {
  totalDays: number;
  hoursUntilExpiry: number;
  leadHours: number;
}): boolean {
  const { totalDays, hoursUntilExpiry, leadHours } = opts;
  if (!Number.isInteger(totalDays) || !Number.isInteger(hoursUntilExpiry)) {
    return false;
  }
  // Duration shorter than 2× lead time → never remind (upstream skips too).
  if (totalDays * 24 < leadHours * 2) return false;
  return hoursUntilExpiry <= leadHours;
}