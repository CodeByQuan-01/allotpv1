"use client";

import { useEffect, useState, type ReactNode } from "react";
import { formatElapsed } from "@/lib/order-labels";

/**
 * Live ticking wait timer for pending OTP orders, e.g. "Waiting 1m 20s".
 *
 * Honestly counts up from `createdAt`; used as the fallback when the API
 * gives no expiry deadline (`expiresAt` is null) — see `CountdownTo` for the
 * countdown variant. The ticket is rendered only after client-side data
 * loads, so the initial Date.now() cannot cause a hydration mismatch; the
 * interval is cleaned up on unmount.
 */
export function ElapsedSince({
  iso,
  prefix = "Waiting",
}: {
  iso: string;
  prefix?: string;
}) {
  const startedAt = Date.parse(iso);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (Number.isNaN(startedAt)) {
    return <span>{prefix} for SMS</span>;
  }

  return (
    <span>
      {prefix}{" "}
      <span className="font-mono tabular-nums">
        {formatElapsed(now - startedAt)}
      </span>
    </span>
  );
}

/** Remaining milliseconds as MM:SS, clamped at zero. */
function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Live ticking countdown to an ISO deadline, e.g. "Auto-refund in 18:42".
 *
 * Ticks every second (interval cleaned up on unmount). A missing or
 * unparsable `iso` renders `fallback`; once the deadline passes,
 * `expiredLabel` shows until the feed reports the next status. Like
 * `ElapsedSince`, this renders only after client-side data loads, so the
 * initial Date.now() cannot cause a hydration mismatch.
 */
export function CountdownTo({
  iso,
  prefix = "Ends in",
  expiredLabel = "Wrapping up…",
  fallback = null,
}: {
  /** ISO 8601 deadline; null/undefined/unparsable values render `fallback`. */
  iso: string | null | undefined;
  prefix?: string;
  /** Shown after the deadline passes, until polling reports a new status. */
  expiredLabel?: string;
  /** Rendered when `iso` is missing or unparsable (default: nothing). */
  fallback?: ReactNode;
}) {
  const deadlineMs = iso == null ? Number.NaN : Date.parse(iso);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (Number.isNaN(deadlineMs)) {
    return <>{fallback}</>;
  }

  const remainingMs = deadlineMs - now;
  if (remainingMs <= 0) {
    return <span>{expiredLabel}</span>;
  }

  return (
    <span>
      {prefix}{" "}
      <span className="font-mono tabular-nums">
        {formatCountdown(remainingMs)}
      </span>
    </span>
  );
}
