"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type CopyState = "idle" | "copied" | "failed";

/**
 * Track the last announced message so repeated copies still get read out
 * (VoiceOver skips an identical consecutive message from the same region).
 */
let lastAnnouncement = "";

/**
 * Copy-to-clipboard button for a delivered OTP code.
 *
 * - Accessible name includes the order reference (via visually hidden text).
 * - Success/failure swaps the icon AND label (never color alone) and writes
 *   into a sibling role="status" live region that is always in the DOM.
 * - Not disabled while showing feedback (copying is idempotent and disabling
 *   would drop keyboard focus); timers are cleared and reset on repeat clicks
 *   and on unmount.
 */
export function CopyCodeButton({
  value,
  orderRef,
}: {
  value: string;
  orderRef: string;
}) {
  const [state, setState] = useState<CopyState>("idle");
  const [announcement, setAnnouncement] = useState("");
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      if (timerRef.current !== undefined) {
        window.clearTimeout(timerRef.current);
      }
    },
    [],
  );

  const handleCopy = useCallback(async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(value);
      ok = true;
    } catch {
      ok = false;
    }

    if (timerRef.current !== undefined) {
      window.clearTimeout(timerRef.current);
    }

    let message = ok
      ? "Copied to clipboard"
      : "Copy failed — select the code to copy it manually";
    if (message === lastAnnouncement) message += "\u00A0";
    lastAnnouncement = message;

    setState(ok ? "copied" : "failed");
    setAnnouncement(message);

    timerRef.current = window.setTimeout(() => {
      setState("idle");
      setAnnouncement("");
      timerRef.current = undefined;
    }, 2500);
  }, [value]);

  const copied = state === "copied";
  const failed = state === "failed";

  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          void handleCopy();
        }}
        className={cn(
          "h-8 gap-1.5 rounded-lg border-slate-200 bg-white px-3 text-xs font-medium text-[#0F172A] shadow-none hover:bg-slate-50",
          "focus-visible:border-[#2563EB] focus-visible:ring-[#2563EB]/30",
          copied &&
            "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-50",
          failed &&
            "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-50",
        )}
      >
        {copied ? (
          <Check size={14} weight="bold" aria-hidden="true" />
        ) : (
          <Copy size={14} aria-hidden="true" />
        )}
        {copied ? "Copied" : failed ? "Copy failed" : "Copy code"}
        <span className="sr-only"> for order {orderRef}</span>
      </Button>
      <span
        role="status"
        aria-live="polite"
        className={cn(
          "text-[11px] font-medium transition-opacity",
          announcement ? "opacity-100" : "opacity-0",
          copied
            ? "text-emerald-700"
            : failed
              ? "text-rose-700"
              : "text-muted-foreground",
        )}
      >
        {announcement || "\u00A0"}
      </span>
    </span>
  );
}
