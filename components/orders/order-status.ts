/**
 * Customer-facing status labels + tones for OTP and SMM orders.
 *
 * Pure display mapping (docs §4–§5): non-terminal statuses drive polling, and
 * unknown/future statuses are humanized gracefully instead of leaking raw
 * backend codes or errors into the UI.
 */

export type StatusTone = "info" | "success" | "warning" | "neutral" | "muted";

export type StatusMeta = {
  label: string;
  tone: StatusTone;
  /** Non-terminal: the order is still expected to change (keep polling). */
  inProgress: boolean;
};

function humanizeStatus(status: string): string {
  const cleaned = status
    .trim()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
  if (!cleaned) return "Status unavailable";
  return cleaned
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

const OTP_STATUS: Record<string, StatusMeta> = {
  pending: { label: "Waiting for SMS", tone: "info", inProgress: true },
  canceling: { label: "Cancelling…", tone: "warning", inProgress: true },
  received: { label: "Code received", tone: "success", inProgress: true },
  captured: { label: "Fulfilled", tone: "success", inProgress: false },
  released: { label: "Expired / Cancelled", tone: "muted", inProgress: false },
  refunded: { label: "Expired / Cancelled", tone: "muted", inProgress: false },
  expired: { label: "Expired", tone: "muted", inProgress: false },
  cancelled: { label: "Cancelled", tone: "muted", inProgress: false },
  needs_reconcile: { label: "Confirming order…", tone: "neutral", inProgress: true },
};

const SMM_STATUS: Record<string, StatusMeta> = {
  pending: { label: "Still Dropping", tone: "info", inProgress: true },
  in_progress: { label: "Still Dropping", tone: "info", inProgress: true },
  processing: { label: "Still Dropping", tone: "info", inProgress: true },
  completed: { label: "Fulfilled", tone: "success", inProgress: false },
  partial: { label: "Partial", tone: "warning", inProgress: false },
  canceled: { label: "Canceled", tone: "muted", inProgress: false },
  needs_reconcile: { label: "Confirming order…", tone: "neutral", inProgress: true },
};

function statusKey(status: string): string {
  return typeof status === "string" ? status : "";
}

export function otpStatusMeta(status: string): StatusMeta {
  const key = statusKey(status);
  const known = OTP_STATUS[key];
  if (known) return known;
  return { label: humanizeStatus(key), tone: "neutral", inProgress: false };
}

export function smmStatusMeta(status: string): StatusMeta {
  const key = statusKey(status);
  const known = SMM_STATUS[key];
  if (known) return known;
  return { label: humanizeStatus(key), tone: "neutral", inProgress: false };
}

export function otpStatusLabel(status: string): string {
  return otpStatusMeta(status).label;
}

export function smmStatusLabel(status: string): string {
  return smmStatusMeta(status).label;
}

export function isOtpInProgress(status: string): boolean {
  return OTP_STATUS[statusKey(status)]?.inProgress ?? false;
}

export function isSmmInProgress(status: string): boolean {
  return SMM_STATUS[statusKey(status)]?.inProgress ?? false;
}
