"use client";

import { useId, useState } from "react";
import "./mail-reveal.css";

type MailRevealProps = {
  className?: string;
};

export function MailReveal({ className }: MailRevealProps) {
  const rawId = useId();
  const clipId = `allotp-env-${rawId.replace(/[^a-zA-Z0-9]/g, "")}`;
  const [paused, setPaused] = useState(false);

  return (
    <div
      className={
        className ? `allotp-mail-reveal ${className}` : "allotp-mail-reveal"
      }
      data-paused={paused ? "true" : "false"}
      role="button"
      tabIndex={0}
      aria-pressed={paused}
      aria-label={
        paused
          ? "Play email envelope animation"
          : "Pause email envelope animation"
      }
      onClick={() => setPaused((prev) => !prev)}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          setPaused((prev) => !prev);
        }
      }}
    >
      <div className="allotp-mail-shadow" aria-hidden="true" />

      {/* Layer 1: Rear open flap (behind rising card) */}
      <svg
        viewBox="0 0 96 36"
        className="allotp-mail-flap-open"
        aria-hidden="true"
      >
        <path
          d="M1,35 L45,4.2 Q48,2 51,4.2 L95,35 Z"
          fill="#DBEAFE"
        />
        <path
          d="M1,35 L45,4.2 Q48,2 51,4.2 L95,35"
          fill="none"
          stroke="#93C5FD"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>

      {/* Layer 1: Back wall + horizontal mouth edge (strictly behind card) */}
      <svg
        viewBox="0 0 96 60"
        className="allotp-mail-back"
        aria-hidden="true"
      >
        <rect
          x="0.6"
          y="0.6"
          width="94.8"
          height="58.8"
          rx="6"
          fill="#EFF6FF"
          stroke="#BFDBFE"
          strokeWidth="1.2"
        />
      </svg>

      {/* Layer 2: Rising AllOTP letter card */}
      <svg
        viewBox="0 0 78 58"
        className="allotp-mail-card"
        aria-hidden="true"
      >
        <rect
          x="0.6"
          y="0.6"
          width="76.8"
          height="56.8"
          rx="5.5"
          fill="#FFFFFF"
          stroke="#BFDBFE"
          strokeWidth="1.2"
        />
        {/* Brand mark */}
        <rect x="8" y="7" width="12" height="12" rx="3" fill="#2563EB" />
        <path
          d="M11.6 15.8L14 9.9L16.4 15.8M12.4 14.1H15.6"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Header bars */}
        <rect x="24" y="9.5" width="22" height="3.2" rx="1.6" fill="#0F172A" />
        <rect x="24" y="15" width="14" height="2.2" rx="1.1" fill="#94A3B8" />
        {/* Verification check dot */}
        <circle cx="65.5" cy="13" r="4.5" fill="#DBEAFE" />
        <path
          d="M63.4 13.1L64.9 14.6L67.8 11.4"
          fill="none"
          stroke="#2563EB"
          strokeWidth="1.35"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Message body */}
        <line x1="8" y1="24" x2="70" y2="24" stroke="#E2E8F0" strokeWidth="1" />
        <rect x="8" y="29.5" width="50" height="3" rx="1.5" fill="#CBD5E1" />
        <rect x="8" y="36" width="38" height="3" rx="1.5" fill="#E2E8F0" />
        <rect x="8" y="42.5" width="44" height="3" rx="1.5" fill="#E2E8F0" />
      </svg>

      {/* Layer 3: Front V-pocket (side folds + bottom fold, zero top line) */}
      <svg
        viewBox="0 0 96 60"
        className="allotp-mail-front"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={`${clipId}-pocket`}>
            <rect x="0" y="0" width="96" height="60" rx="6" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId}-pocket)`}>
          <path d="M0,0 L48,31 L0,60 Z" fill="#F8FAFC" />
          <path d="M96,0 L48,31 L96,60 Z" fill="#F1F5F9" />
          <path
            d="M0,60 L43.5,29.5 Q48,26.2 52.5,29.5 L96,60 Z"
            fill="#FFFFFF"
          />
          <path
            d="M0,1 L44.2,30.2 M96,1 L51.8,30.2"
            fill="none"
            stroke="#DBEAFE"
            strokeWidth="1.1"
          />
          <path
            d="M0,59.5 L43.5,29.5 Q48,26.2 52.5,29.5 L96,59.5"
            fill="none"
            stroke="#BFDBFE"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
        </g>
        <path
          d="M0.6,2.5 L0.6,54 Q0.6,59.4 6,59.4 L90,59.4 Q95.4,59.4 95.4,54 L95.4,2.5"
          fill="none"
          stroke="#BFDBFE"
          strokeWidth="1.2"
        />
      </svg>

      {/* Layer 4: Closed outer flap (hides cleanly at 25% before card rises) */}
      <svg
        viewBox="0 0 96 36"
        className="allotp-mail-flap-closed"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={`${clipId}-flap`}>
            <rect x="0" y="0" width="96" height="60" rx="6" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId}-flap)`}>
          <path
            d="M0,0 L96,0 L96,1.2 L51.5,31.5 Q48,34 44.5,31.5 L0,1.2 Z"
            fill="#FFFFFF"
          />
          <path
            d="M0.6,1.2 L44.5,31.5 Q48,34 51.5,31.5 L95.4,1.2"
            fill="none"
            stroke="#BFDBFE"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path
            d="M5,0.6 L91,0.6"
            fill="none"
            stroke="#BFDBFE"
            strokeWidth="1.2"
          />
        </g>
        {/* Minimal AllOTP blue seal */}
        <circle cx="48" cy="29.5" r="5" fill="#2563EB" />
        <circle cx="48" cy="29.5" r="1.7" fill="#FFFFFF" />
      </svg>
    </div>
  );
}
