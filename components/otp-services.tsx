"use client";

import { useState, useMemo, useEffect, useRef, useId } from 'react';

/**
 * Default OTP temporary SMS verification catalog (extensible via the `services` prop).
 * Starts with the exact 8 top services from the reference design in order,
 * followed by additional services across Social, AI apps, Shopping, Gaming, Food, and Dating.
 */
const DEFAULT_SERVICES = [
  { id: 'whatsapp', name: 'WhatsApp', category: 'Social', tier: 'Standard', price: 9.0, status: 'Available' },
  { id: 'telegram', name: 'Telegram', category: 'Social', tier: 'Standard', price: 9.0, status: 'Available' },
  { id: 'google-gmail', name: 'Google / Gmail', category: 'Social', tier: 'Premium', price: 12.0, status: 'Available' },
  { id: 'openai-chatgpt', name: 'OpenAI / ChatGPT', category: 'AI apps', tier: 'Premium', price: 12.0, status: 'Available' },
  { id: 'netflix', name: 'Netflix', category: 'Social', tier: 'Standard', price: 9.0, status: 'Available' },
  { id: 'apple', name: 'Apple', category: 'Social', tier: 'Premium', price: 12.0, status: 'Available' },
  { id: 'instagram', name: 'Instagram', category: 'Social', tier: 'Standard', price: 9.0, status: 'Available' },
  { id: 'tiktok', name: 'TikTok', category: 'Social', tier: 'Standard', price: 9.0, status: 'Available' },
];

const CATEGORIES = ['All', 'Social', 'AI apps', 'Shopping', 'Gaming', 'Food', 'Dating'];
const TIERS = ['All tiers', 'Standard', 'Premium'];

const COUNTRIES = [
  { code: 'NG', name: 'Nigeria', dial: '+234', sample: '+234 803 482 1940' },
  { code: 'US', name: 'United States', dial: '+1', sample: '+1 (415) 890-4312' },
  { code: 'GB', name: 'United Kingdom', dial: '+44', sample: '+44 7700 900418' },
  { code: 'CA', name: 'Canada', dial: '+1', sample: '+1 (416) 555-0194' },
];

const INITIAL_VISIBLE_COUNT = 8;
const EXPIRY_SECONDS = 15 * 60; // 15 minutes

function formatNaira(amount: number) {
  return (
    '₦' +
    Number(amount).toLocaleString('en-NG', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

function formatCountdown(seconds: number) {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function generateOtpCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function copyTextToClipboard(text: string) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  try {
    document.execCommand('copy');
  } finally {
    document.body.removeChild(textarea);
  }
  return Promise.resolve();
}

/**
 * Clean inline SVG icons for the category filter pills. Zero emojis.
 */
function CategoryIcon({ category }: { category: string }) {
  const cls = 'h-4 w-4 shrink-0';
  switch (category) {
    case 'All':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case 'Social':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case 'AI apps':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <rect x="3" y="8" width="18" height="12" rx="3" />
          <path d="M12 8V4" />
          <circle cx="12" cy="3" r="1" />
          <circle cx="9" cy="14" r="1" />
          <circle cx="15" cy="14" r="1" />
        </svg>
      );
    case 'Shopping':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
          <line x1="3" y1="6" x2="21" y2="6" />
          <path d="M16 10a4 4 0 0 1-8 0" />
        </svg>
      );
    case 'Gaming':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <rect x="2" y="6" width="20" height="12" rx="4" />
          <path d="M6 12h4" />
          <path d="M8 10v4" />
          <circle cx="15.5" cy="11" r="1" />
          <circle cx="17.5" cy="13" r="1" />
        </svg>
      );
    case 'Food':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
          <path d="M7 2v20" />
          <path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
        </svg>
      );
    case 'Dating':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
        </svg>
      );
    default:
      return null;
  }
}

/**
 * Authentic brand-colored 48x48px inline SVG app tile.
 * Uses React's useId() to scope gradient IDs cleanly across re-renders, filtering, and modals.
 */
function ServiceIcon({ id, name, size = 48 }: { id: string; name: string; size?: number }) {
  const reactId = useId();
  const safeId = reactId.replace(/:/g, '');
  const style = { width: `${size}px`, height: `${size}px` };

  const wrapperClass =
    'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl shadow-[0_6px_16px_-6px_rgba(15,23,42,0.22)]';

  switch (id) {
    case 'whatsapp':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#25D366" />
            <path
              d="M24 11.5c-6.9 0-12.5 5.6-12.5 12.5 0 2.3.6 4.4 1.7 6.3L11.5 36.5l6.4-1.7c1.8 1 3.9 1.6 6.1 1.6 6.9 0 12.5-5.6 12.5-12.5S30.9 11.5 24 11.5Z"
              stroke="#FFFFFF"
              strokeWidth="2.6"
              strokeLinejoin="round"
            />
            <path
              d="M19.5 18.8c.3-.6.8-.6 1.2-.6h1c.3 0 .6.2.8.6l1 2.4c.1.3.1.7-.2 1l-.7.8c-.2.2-.3.5-.1.8.6 1.1 1.8 2.3 3 3 .3.2.6.1.8-.1l.8-.8c.3-.3.7-.3 1-.2l2.3 1.1c.4.2.6.5.5.9l-.3 1.1c-.2.6-.7 1-1.3 1.2-1.8.4-4.2-.2-6.8-2.4-2.5-2.1-3.8-4.4-4-6.4-.1-.8.3-1.7 1-2.4Z"
              fill="#FFFFFF"
            />
          </svg>
        </div>
      );
    case 'telegram':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#26A5E4" />
            <path
              d="M35.5 14.2 12.3 23.1c-.9.3-.9 1.6 0 1.9l5.7 1.9 2.2 6.8c.3.8 1.3 1 1.9.4l3.2-3.2 6.1 4.5c.8.6 1.9.1 2.1-.8l3.7-18.8c.2-1-.8-1.9-1.7-1.6Z"
              fill="#FFFFFF"
            />
            <path d="M20.2 26.9 32.1 18l-8.9 10.6-.8 4.4-2.2-6.1Z" fill="#BAE6FD" />
          </svg>
        </div>
      );
    case 'google-gmail':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#FFFFFF" />
            <rect x="0.75" y="0.75" width="46.5" height="46.5" rx="11.25" stroke="#E2E8F0" strokeWidth="1.5" />
            <path d="M12 17.5V31c0 1.1.9 2 2 2h3V21.8L24 27l7-5.2V33h3c1.1 0 2-.9 2-2V17.5c0-1.6-1.8-2.6-3.2-1.6L24 22.5l-8.8-6.6c-1.4-1-3.2 0-3.2 1.6Z" fill="#EA4335" />
            <path d="M36 17.5V31c0 1.1-.9 2-2 2h-3V21.8l5-3.8Z" fill="#4285F4" />
          </svg>
        </div>
      );
    case 'openai-chatgpt':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#10A37F" />
            <path
              d="M24 12.5c2.2 0 4.2 1.1 5.3 3 2.1.2 3.9 1.4 4.8 3.3 1 2 .8 4.4-.5 6.1.3 2.1-.4 4.2-2 5.6-1.6 1.4-3.8 1.9-5.9 1.2-1.6 1.4-3.8 2-5.9 1.4-2.1-.5-3.8-2.1-4.4-4.2-2-.8-3.4-2.6-3.7-4.8-.3-2.1.6-4.2 2.2-5.5.1-2.2 1.3-4.1 3.2-5.1 1.9-1 4.2-1 6.1.1.3-.1.5-.1.8-.1Z"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <circle cx="24" cy="24" r="3.5" fill="#FFFFFF" />
          </svg>
        </div>
      );
    case 'netflix':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#141414" />
            <rect x="15" y="11" width="5.5" height="26" rx="1" fill="#B20710" />
            <rect x="27.5" y="11" width="5.5" height="26" rx="1" fill="#B20710" />
            <path d="M15 11h5.5L33 37h-5.5L15 11Z" fill="#E50914" />
          </svg>
        </div>
      );
    case 'apple':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#111827" />
            <path
              d="M29.4 24.4c0-2.8 2.3-4.2 2.4-4.3-1.3-1.9-3.4-2.2-4.1-2.2-1.7-.2-3.4 1-4.3 1-.9 0-2.3-1-3.7-1-1.9 0-3.7 1.1-4.7 2.9-2 3.5-.5 8.6 1.4 11.4 1 1.4 2.1 2.9 3.6 2.9 1.4-.1 2-.9 3.7-.9s2.2.9 3.7.9c1.5 0 2.5-1.4 3.4-2.8 1.1-1.6 1.5-3.1 1.5-3.2 0 0-2.9-1.1-2.9-4.7ZM26.6 16c.8-.9 1.3-2.2 1.1-3.5-1.1 0-2.5.8-3.3 1.7-.7.8-1.3 2.1-1.2 3.4 1.3.1 2.6-.7 3.4-1.6Z"
              fill="#FFFFFF"
            />
            <circle cx="19.5" cy="24.5" r="2.2" fill="#10A37F" />
            <circle cx="28.5" cy="24.5" r="2.2" fill="#10A37F" />
          </svg>
        </div>
      );
    case 'instagram': {
      const gradId = `ig-${safeId}`;
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <defs>
              <linearGradient id={gradId} x1="4" y1="44" x2="44" y2="4" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#F58529" />
                <stop offset="35%" stopColor="#DD2A7B" />
                <stop offset="70%" stopColor="#8134AF" />
                <stop offset="100%" stopColor="#515BD4" />
              </linearGradient>
            </defs>
            <rect width="48" height="48" rx="12" fill={`url(#${gradId})`} />
            <rect x="11.5" y="11.5" width="25" height="25" rx="7" stroke="#FFFFFF" strokeWidth="2.8" />
            <circle cx="24" cy="24" r="5.8" stroke="#FFFFFF" strokeWidth="2.8" />
            <circle cx="31.2" cy="16.8" r="1.8" fill="#FFFFFF" />
          </svg>
        </div>
      );
    }
    case 'tiktok':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#010101" />
            <g transform="translate(-1.2, -1.1)">
              <path d="M27.8 11h3.7c.3 2.5 1.9 4.7 4.4 5.4v3.8c-1.7 0-3.2-.5-4.4-1.3v8.4c0 4.6-3.7 8.3-8.3 8.3s-8.3-3.7-8.3-8.3 3.7-8.3 8.3-8.3c.4 0 .9 0 1.3.1v3.9c-.4-.1-.8-.2-1.3-.2-2.4 0-4.4 2-4.4 4.4s2 4.4 4.4 4.4s4.6-2 4.6-4.5V11Z" fill="#25F4EE" />
            </g>
            <g transform="translate(1.2, 1.1)">
              <path d="M27.8 11h3.7c.3 2.5 1.9 4.7 4.4 5.4v3.8c-1.7 0-3.2-.5-4.4-1.3v8.4c0 4.6-3.7 8.3-8.3 8.3s-8.3-3.7-8.3-8.3 3.7-8.3 8.3-8.3c.4 0 .9 0 1.3.1v3.9c-.4-.1-.8-.2-1.3-.2-2.4 0-4.4 2-4.4 4.4s2 4.4 4.4 4.4s4.6-2 4.6-4.5V11Z" fill="#FE2C55" />
            </g>
            <g transform="translate(1.2, 1.1)">
              <path d="M27.8 11h3.7c.3 2.5 1.9 4.7 4.4 5.4v3.8c-1.7 0-3.2-.5-4.4-1.3v8.4c0 4.6-3.7 8.3-8.3 8.3s-8.3-3.7-8.3-8.3 3.7-8.3 8.3-8.3c.4 0 .9 0 1.3.1v3.9c-.4-.1-.8-.2-1.3-.2-2.4 0-4.4 2-4.4 4.4s2 4.4 4.4 4.4s4.6-2 4.6-4.5V11Z" fill="#FFFFFF" />
            </g>
          </svg>
        </div>
      );
    case 'twitter-x':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#000000" />
            <path d="M26.9 21.6 35.8 11h-2.1l-7.7 9.2L19.8 11h-7.1l9.3 13.7-9.3 11.1h2.1l8.1-9.7 6.5 9.7h7.1l-9.6-14.2Zm-2.9 3.4-.9-1.4-7.6-11.1h3.2l6.1 8.9.9 1.4 7.9 11.5h-3.2l-6.4-9.3Z" fill="#FFFFFF" />
          </svg>
        </div>
      );
    case 'facebook':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#1877F2" />
            <path d="M26.4 37V25.6h3.8l.6-4.4h-4.4v-2.8c0-1.3.4-2.2 2.2-2.2H31v-4c-.4-.1-1.9-.2-3.5-.2-3.5 0-5.9 2.1-5.9 6v3.2h-4v4.4h4V37h4.8Z" fill="#FFFFFF" />
          </svg>
        </div>
      );
    case 'snapchat':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#FFFC00" />
            <rect x="0.75" y="0.75" width="46.5" height="46.5" rx="11.25" stroke="#E2E8F0" strokeWidth="1.5" />
            <text x="24" y="29" textAnchor="middle" fontSize="13.5" fontWeight="800" fontFamily="Plus Jakarta Sans, sans-serif">
              <tspan fill="#E53238">e</tspan>
              <tspan fill="#0064D2">b</tspan>
              <tspan fill="#F5AF02">a</tspan>
              <tspan fill="#86B817">y</tspan>
            </text>
          </svg>
        </div>
      );
    case 'aliexpress':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#FF4747" />
            <path d="M14 19h20l-1.8 14.5c-.2 1.4-1.4 2.5-2.8 2.5H18.6c-1.4 0-2.6-1.1-2.8-2.5L14 19Z" stroke="#FFFFFF" strokeWidth="2.6" strokeLinejoin="round" />
            <path d="M19 19v-2.5a5 5 0 0 1 10 0V19" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" />
          </svg>
        </div>
      );
    case 'shein':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#0F172A" />
            <text x="24" y="31" textAnchor="middle" fill="#FFFFFF" fontSize="22" fontWeight="800" fontFamily="Plus Jakarta Sans, sans-serif">S</text>
          </svg>
        </div>
      );
    case 'uber-eats':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#06C167" />
            <path d="M12.5 19h17.2c3.2 0 5.8 2.2 5.8 5s-2.6 5-5.8 5h-9.4l-2.6-3h11.6c1.1 0 1.9-.7 1.9-1.5s-.8-1.5-1.9-1.5H15.2l-2.7-4Z" fill="#FFFFFF" />
          </svg>
        </div>
      );
    case 'doordash':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#FF3008" />
            <path d="M12.5 19h17.2c3.2 0 5.8 2.2 5.8 5s-2.6 5-5.8 5h-9.4l-2.6-3h11.6c1.1 0 1.9-.7 1.9-1.5s-.8-1.5-1.9-1.5H15.2l-2.7-4Z" fill="#FFFFFF" />
          </svg>
        </div>
      );
    case 'tinder': {
      const gradId = `tinder-${safeId}`;
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <defs>
              <linearGradient id={gradId} x1="8" y1="44" x2="40" y2="4" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FD297B" />
                <stop offset="100%" stopColor="#FF655B" />
              </linearGradient>
            </defs>
            <rect width="48" height="48" rx="12" fill={`url(#${gradId})`} />
            <path d="M25.5 12c1.2 4.3 5 6.8 6.8 11.2 1.6 3.9.4 9.1-3.3 11.4-3.7 2.2-8.7 1.8-11.8-1.2-3.2-3.1-3.5-8.4-.7-12 .5-.7 1.2-1.3 1.9-1.8.2 1.6.9 2.9 2.2 3.5-.3-4.6 1.5-8.5 4.9-11.1Z" fill="#FFFFFF" />
          </svg>
        </div>
      );
    }
    case 'bumble':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#FFC629" />
            <path d="M24 12.5 34 18.2v11.6L24 35.5 14 29.8V18.2l10-5.7Z" fill="#FFFFFF" stroke="#0F172A" strokeWidth="2.2" strokeLinejoin="round" />
            <line x1="18" y1="21.5" x2="30" y2="21.5" stroke="#0F172A" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="16.8" y1="25.5" x2="31.2" y2="25.5" stroke="#0F172A" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="19.5" y1="29.5" x2="28.5" y2="29.5" stroke="#0F172A" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </div>
      );
    case 'claude':
      return (
        <div className={wrapperClass} style={style} aria-hidden="true">
          <svg viewBox="0 0 48 48" className="h-full w-full" fill="none">
            <rect width="48" height="48" rx="12" fill="#D97757" />
            <path d="M24 13v22M13 24h22M16.2 16.2l15.6 15.6M31.8 16.2 16.2 31.8" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" />
          </svg>
        </div>
      );
    default: {
      const initials = (name || '?')
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0])
        .join('')
        .toUpperCase();
      return (
        <div
          className={`${wrapperClass} bg-[#2563EB] text-sm font-extrabold text-[#FFFFFF]`}
          style={style}
          aria-hidden="true"
        >
          {initials}
        </div>
      );
    }
  }
}

/**
 * Reusable AllotpFooter Component
 */
export function OtpServices({
  services = DEFAULT_SERVICES,
  onBuy = () => {},
}: {
  services?: typeof DEFAULT_SERVICES;
  onBuy?: (service: typeof DEFAULT_SERVICES[0]) => void;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [activeTier, setActiveTier] = useState('All tiers');
  const [isExpanded, setIsExpanded] = useState(false);
  const [selectedService, setSelectedService] = useState<(typeof DEFAULT_SERVICES)[0] | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  // Dynamically load Plus Jakarta Sans font
  useEffect(() => {
    const linkId = 'plus-jakarta-sans-font';
    if (!document.getElementById(linkId)) {
      const link = document.createElement('link');
      link.id = linkId;
      link.rel = 'stylesheet';
      link.href =
        'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';
      document.head.appendChild(link);
    }
  }, []);

  // Keyboard shortcut: "/" to focus search, "Escape" to clear search when focused
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (selectedService) return;
      const tag = document.activeElement?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape' && document.activeElement === searchInputRef.current) {
        setSearchQuery('');
        searchInputRef.current?.blur();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [selectedService]);

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return services.filter((service) => {
      const matchesSearch =
        !q ||
        service.name.toLowerCase().includes(q) ||
        service.category.toLowerCase().includes(q);
      const matchesCategory = activeCategory === 'All' || service.category === activeCategory;
      const matchesTier = activeTier === 'All tiers' || service.tier === activeTier;
      return matchesSearch && matchesCategory && matchesTier;
    });
  }, [services, searchQuery, activeCategory, activeTier]);

  const isFiltering =
    searchQuery.trim() !== '' || activeCategory !== 'All' || activeTier !== 'All tiers';

  const visibleServices = useMemo(() => {
    if (isFiltering || isExpanded) return filteredServices;
    return filteredServices.slice(0, INITIAL_VISIBLE_COUNT);
  }, [filteredServices, isFiltering, isExpanded]);

  const canToggleExpand = !isFiltering && filteredServices.length > INITIAL_VISIBLE_COUNT;

  const handleResetFilters = () => {
    setSearchQuery('');
    setActiveCategory('All');
    setActiveTier('All tiers');
    setIsExpanded(false);
  };

  return (
    <div
      className="min-h-screen w-full overflow-x-hidden bg-[#FFFFFF] text-[#0F172A] antialiased"
      style={{
        fontFamily:
          '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
    >
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        {/* Hero Banner */}
        <section
          className="mb-6 rounded-2xl bg-[#2563EB] px-6 py-7 text-[#FFFFFF] shadow-[0_14px_32px_-12px_rgba(37,99,235,0.45)] sm:px-8 sm:py-8"
          aria-labelledby="otp-hero-title"
        >
          <h1
            id="otp-hero-title"
            className="text-2xl font-extrabold tracking-[-0.03em] sm:text-[2rem] sm:leading-tight"
          >
            Get a number for your OTP
          </h1>
          <p className="mt-1.5 text-sm font-medium text-[#FFFFFF]/90 sm:text-base">
            Temporary SMS numbers for app verification.
          </p>
        </section>

        {/* Search Bar */}
        <div className="relative mb-4">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0F172A]/45"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search WhatsApp, Gmail, Tinder..."
            aria-label="Search apps for OTP verification"
            className="h-12 w-full rounded-xl border border-[#BFDBFE] bg-[#FFFFFF] pl-11 pr-11 text-sm font-medium text-[#0F172A] placeholder:text-[#0F172A]/45 transition-all focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                searchInputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[#0F172A]/50 transition-colors hover:bg-[#DBEAFE] hover:text-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}
        </div>

        {/* Category Pills & Optional Tier Segmented Control */}
        <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            className="flex flex-wrap items-center gap-2"
            role="tablist"
            aria-label="Filter by app category"
          >
            {CATEGORIES.map((category) => {
              const isActive = activeCategory === category;
              return (
                <button
                  key={category}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveCategory(category)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1 sm:text-sm ${
                    isActive
                      ? 'bg-[#2563EB] text-[#FFFFFF] shadow-[0_4px_12px_-4px_rgba(37,99,235,0.5)]'
                      : 'bg-[#DBEAFE] text-[#0F172A] hover:bg-[#BFDBFE]/70'
                  }`}
                >
                  <CategoryIcon category={category} />
                  <span>{category}</span>
                </button>
              );
            })}
          </div>

          <div
            className="inline-flex w-fit items-center rounded-full border border-[#BFDBFE] bg-[#FFFFFF] p-1"
            role="group"
            aria-label="Filter by service tier"
          >
            {TIERS.map((tier) => {
              const isActive = activeTier === tier;
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setActiveTier(tier)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                    isActive
                      ? 'bg-[#2563EB] text-[#FFFFFF]'
                      : 'text-[#0F172A]/75 hover:bg-[#DBEAFE]/60 hover:text-[#0F172A]'
                  }`}
                >
                  {tier}
                </button>
              );
            })}
          </div>
        </div>

        {/* Service Card Grid */}
        {visibleServices.length > 0 ? (
          <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {visibleServices.map((service) => (
              <button
                key={service.id}
                type="button"
                onClick={() => setSelectedService(service)}
                className="group flex h-full w-full items-center gap-4 rounded-2xl border border-[#BFDBFE] bg-[#FFFFFF] p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB] hover:shadow-[0_14px_28px_-14px_rgba(37,99,235,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                >
                <div className="transition-transform duration-200 group-hover:scale-105">
                  <ServiceIcon id={service.id} name={service.name} size={48} />
                </div>

                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-[0.98rem] font-bold leading-snug tracking-[-0.015em] text-[#0F172A]">
                    {service.name}
                  </h2>
                  <p className="text-xs font-medium text-[#0F172A]/60">
                    {service.tier}
                  </p>
                  <p className="mt-1 text-base font-extrabold leading-none text-[#2563EB] tabular-nums">
                    {formatNaira(service.price)}
                  </p>
                  <span className="mt-2 inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                    {service.status}
                  </span>
                </div>
              </button>
            ))}
          </div>
        ) : (
          /* Clean Empty State */
          <div className="flex flex-col items-center justify-center rounded-2xl border border-[#BFDBFE] bg-[#DBEAFE]/20 px-6 py-14 text-center">
            <h2 className="text-base font-bold text-[#0F172A]">No matching apps found</h2>
            <p className="mt-1 max-w-sm text-sm text-[#0F172A]/65">
              Try a different search term or reset your category and tier filters.
            </p>
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-5 inline-flex h-10 items-center justify-center rounded-full bg-[#2563EB] px-5 text-sm font-bold text-[#FFFFFF] shadow-[0_6px_16px_-6px_rgba(37,99,235,0.48)] transition-all hover:bg-[#2563EB]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              Reset filters
            </button>
          </div>
        )}

        {/* Expand / Collapse Toggle Button (count-free) */}
        {canToggleExpand && (
          <div className="mt-8 flex justify-center">
            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              className="inline-flex h-11 items-center justify-center rounded-full bg-[#2563EB] px-7 text-sm font-bold text-[#FFFFFF] shadow-[0_8px_20px_-8px_rgba(37,99,235,0.55)] transition-all hover:-translate-y-0.5 hover:bg-[#2563EB]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            >
              <span>{isExpanded ? 'Show less' : 'Show all'}</span>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`h-4 w-4 transition-transform duration-200 ${
                  isExpanded ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
          </div>
        )}
      </main>

      {/* Two-Step OTP Number Modal */}
      <OtpModal
        service={selectedService}
        onClose={() => setSelectedService(null)}
      />
    </div>
  );
}

/**
 * Interactive Two-Step OTP Number Modal:
 * Step 1: Select Country Route & Request Number
 * Step 2: Active Number, Copy Button, Live 15:00 Countdown, Simulate SMS & OTP Code Copy
 */
function OtpModal({ service, onClose }: { service: (typeof DEFAULT_SERVICES)[0] | null; onClose: () => void }) {
  const [step, setStep] = useState(1);
  const [selectedCountry, setSelectedCountry] = useState(COUNTRIES[0]);
  const [remainingSeconds, setRemainingSeconds] = useState(EXPIRY_SECONDS);
  const [smsCode, setSmsCode] = useState<string | null>(null);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Reset modal state whenever a different service is opened
  useEffect(() => {
    setStep(1);
    setSelectedCountry(COUNTRIES[0]);
    setRemainingSeconds(EXPIRY_SECONDS);
    setSmsCode(null);
    setCopiedPhone(false);
    setCopiedCode(false);
  }, [service?.id]);

  // Body scroll lock & Escape key to close
  useEffect(() => {
    if (!service) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [service, onClose]);

  // Live 15:00 expiry countdown timer during Step 2
  useEffect(() => {
    if (!service || step !== 2) return;
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [service, step]);

  if (!service) return null;

  const handleRequestNumber = () => {
    setRemainingSeconds(EXPIRY_SECONDS);
    setSmsCode(null);
    setStep(2);
  };

  const handleCopyPhone = async () => {
    await copyTextToClipboard(selectedCountry.sample);
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 1800);
  };

  const handleSimulateSms = () => {
    setSmsCode(generateOtpCode());
  };

  const handleCopyCode = async () => {
    if (!smsCode) return;
    await copyTextToClipboard(smsCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleRelease = () => {
    setStep(1);
    setSmsCode(null);
    setRemainingSeconds(EXPIRY_SECONDS);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="otp-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative max-h-[90vh] w-full max-w-[490px] overflow-y-auto rounded-2xl border border-[#BFDBFE] bg-[#FFFFFF] p-6 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.28)] sm:p-7">
        {/* Modal Header */}
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <ServiceIcon id={service.id} name={service.name} size={44} />
            <div>
              <h2
                id="otp-modal-title"
                className="text-lg font-extrabold tracking-[-0.02em] text-[#0F172A]"
              >
                {service.name}
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs font-semibold text-[#0F172A]/65">
                <span>{service.category}</span>
                <span aria-hidden="true">·</span>
                <span>{service.tier}</span>
                <span aria-hidden="true">·</span>
                <span className="font-bold text-[#2563EB] tabular-nums">
                  {formatNaira(service.price)}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#BFDBFE] bg-[#FFFFFF] text-[#0F172A] transition-colors hover:border-[#2563EB] hover:bg-[#DBEAFE] hover:text-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {step === 1 ? (
          <div>
            <p className="mb-3 text-xs font-bold uppercase tracking-[0.05em] text-[#0F172A]/65">
              Select country route
            </p>
            <div className="mb-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {COUNTRIES.map((country) => {
                const isSelected = selectedCountry.code === country.code;
                return (
                  <button
                    key={country.code}
                    type="button"
                    onClick={() => setSelectedCountry(country)}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                      isSelected
                        ? 'border-[#2563EB] bg-[#DBEAFE]/65 text-[#0F172A] shadow-[0_2px_10px_-4px_rgba(37,99,235,0.35)]'
                        : 'border-[#BFDBFE] bg-[#FFFFFF] text-[#0F172A] hover:border-[#2563EB] hover:bg-[#DBEAFE]/30'
                    }`}
                  >
                    <div>
                      <span className="block text-sm font-bold">{country.name}</span>
                      <span className="text-xs font-medium text-[#0F172A]/60 tabular-nums">
                        {country.dial}
                      </span>
                    </div>
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full border text-[10px] font-bold ${
                        isSelected
                          ? 'border-[#2563EB] bg-[#2563EB] text-[#FFFFFF]'
                          : 'border-[#BFDBFE] bg-[#FFFFFF]'
                      }`}
                      aria-hidden="true"
                    >
                      {isSelected ? '✓' : ''}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mb-5 rounded-xl border border-[#BFDBFE] bg-[#DBEAFE]/35 p-3.5 text-xs leading-relaxed text-[#0F172A]/75">
              Single-use temporary SMS verification number for <strong>{service.name}</strong>.
              Numbers remain active for 15 minutes and auto-refund if no SMS arrives before expiry.
            </div>

            <div className="flex flex-col-reverse gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-[#BFDBFE] bg-[#FFFFFF] px-5 text-sm font-semibold text-[#0F172A] transition-colors hover:border-[#2563EB] hover:bg-[#DBEAFE]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRequestNumber}
                className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-[#2563EB] bg-[#2563EB] px-5 text-sm font-bold text-[#FFFFFF] shadow-[0_6px_16px_-6px_rgba(37,99,235,0.48)] transition-all hover:bg-[#2563EB]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
              >
                <span>Get number</span>
                <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        ) : (
          <div>
            {/* Assigned Number Box */}
            <div className="mb-4 rounded-xl border border-[#BFDBFE] bg-[#DBEAFE]/40 p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.05em] text-[#0F172A]/60">
                  {selectedCountry.name} temporary number
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#BFDBFE] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-bold text-[#2563EB] tabular-nums">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                  {formatCountdown(remainingSeconds)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-lg font-extrabold tracking-tight text-[#0F172A] tabular-nums">
                  {selectedCountry.sample}
                </span>
                <button
                  type="button"
                  onClick={handleCopyPhone}
                  className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-[#BFDBFE] bg-[#FFFFFF] px-3 text-xs font-bold text-[#2563EB] transition-colors hover:border-[#2563EB] hover:bg-[#2563EB] hover:text-[#FFFFFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  {copiedPhone ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            {/* Live SMS Inbox */}
            <div className="mb-5 rounded-xl border border-[#BFDBFE] bg-[#FFFFFF] p-4">
              {!smsCode ? (
                <div className="flex flex-col items-center py-3 text-center">
                  <div className="mb-2.5 flex items-center gap-2 text-sm font-bold text-[#0F172A]">
                    <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#2563EB] opacity-60" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#2563EB]" />
                    </span>
                    <span>Waiting for SMS...</span>
                  </div>
                  <p className="mb-4 max-w-xs text-xs text-[#0F172A]/60">
                    Use the number above in {service.name}. Incoming OTP codes appear here automatically.
                  </p>
                  <button
                    type="button"
                    onClick={handleSimulateSms}
                    className="inline-flex h-9 items-center justify-center rounded-lg border border-[#BFDBFE] bg-[#DBEAFE] px-4 text-xs font-bold text-[#2563EB] transition-colors hover:border-[#2563EB] hover:bg-[#2563EB] hover:text-[#FFFFFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    Simulate SMS
                  </button>
                </div>
              ) : (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-[0.05em] text-[#0F172A]/60">
                      SMS received
                    </span>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                      Delivered
                    </span>
                  </div>
                  <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-[#BFDBFE] bg-[#DBEAFE]/45 px-4 py-3">
                    <span className="text-2xl font-extrabold tracking-[0.14em] text-[#2563EB] tabular-nums">
                      {smsCode}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-[#2563EB] bg-[#2563EB] px-3.5 text-xs font-bold text-[#FFFFFF] transition-colors hover:bg-[#2563EB]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                    >
                      {copiedCode ? 'Copied' : 'Copy code'}
                    </button>
                  </div>
                  <p className="text-xs leading-relaxed text-[#0F172A]/70">
                    Message preview: &ldquo;Your {service.name} verification code is {smsCode}. Do not share this code with anyone.&rdquo;
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={handleRelease}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-[#BFDBFE] bg-[#FFFFFF] px-5 text-sm font-semibold text-[#0F172A] transition-colors hover:border-[#2563EB] hover:bg-[#DBEAFE]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                Release number
              </button>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-11 flex-1 items-center justify-center rounded-xl border border-[#2563EB] bg-[#2563EB] px-5 text-sm font-bold text-[#FFFFFF] transition-colors hover:bg-[#2563EB]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
