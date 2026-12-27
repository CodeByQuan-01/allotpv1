"use client";

import { useEffect, useRef } from "react";

/**
 * Minimal Cloudflare Turnstile widget (explicit render, no extra dependency).
 * The token is handed to `onToken` and must be sent to Better Auth as the
 * `x-captcha-response` header on captcha-protected endpoints
 * (`/sign-up/email`, `/sign-in/email`, `/request-password-reset`).
 *
 * Remount the component (e.g. via a changing `key`) to reset the widget
 * after a failed submission — Turnstile tokens are single-use.
 */

type TurnstileWindow = Window & {
  turnstile?: {
    render: (container: HTMLElement, options: Record<string, unknown>) => string;
    remove: (widgetId: string) => void;
    reset: (widgetId: string) => void;
  };
};

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let scriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  const w = window as TurnstileWindow;
  if (w.turnstile) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        scriptPromise = null;
        reject(new Error("Failed to load Turnstile script"));
      };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

export function Turnstile({
  siteKey,
  onToken,
  onError,
  className,
}: {
  siteKey: string;
  onToken: (token: string | null) => void;
  onError?: () => void;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  // Keep latest callbacks without re-rendering the widget.
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    let cancelled = false;

    loadTurnstileScript()
      .then(() => {
        const w = window as TurnstileWindow;
        if (cancelled || !containerRef.current || !w.turnstile) return;
        widgetIdRef.current = w.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: "light",
          callback: (token: string) => onTokenRef.current(token),
          "expired-callback": () => onTokenRef.current(null),
          "error-callback": () => {
            onTokenRef.current(null);
            onErrorRef.current?.();
          },
        });
      })
      .catch(() => onErrorRef.current?.());

    return () => {
      cancelled = true;
      const w = window as TurnstileWindow;
      if (widgetIdRef.current && w.turnstile) {
        w.turnstile.remove(widgetIdRef.current);
      }
      widgetIdRef.current = null;
    };
  }, [siteKey]);

  return <div ref={containerRef} className={className} data-slot="turnstile" />;
}