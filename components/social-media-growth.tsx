"use client";

import { useState, useMemo, useEffect, useId } from 'react';

/**
 * Exact Starter SMM service highlights.
 * Strict adherence to the requested pricing, tiers, routes, and placeholders.
 */
const SERVICES = [
  {
    id: 'instagram-followers',
    name: 'Instagram Followers',
    price: 2.1,
    formatted: '₦2.10',
    tier: 'Option A – Standard',
    tierKey: 'option-a',
    platform: 'instagram',
    routeNote: 'Standard direct route · Steady refill-ready delivery',
    placeholder: 'https://instagram.com/yourhandle',
  },
  {
    id: 'tiktok-views',
    name: 'TikTok Views',
    price: 7.2,
    formatted: '₦7.20',
    tier: 'Option A – Standard',
    tierKey: 'option-a',
    platform: 'tiktok',
    routeNote: 'Standard direct route · Fast video indexing',
    placeholder: 'https://tiktok.com/@user/video/...',
  },
  {
    id: 'youtube-subscribers',
    name: 'YouTube Subscribers',
    price: 22.9,
    formatted: '₦22.90',
    tier: 'Option B – Backup',
    tierKey: 'option-b',
    platform: 'youtube',
    routeNote: 'Backup redundancy route · Priority failover stability',
    placeholder: 'https://youtube.com/@yourchannel',
  },
  {
    id: 'twitter-x-retweets',
    name: 'Twitter / X Retweets',
    price: 63.0,
    formatted: '₦63.00',
    tier: 'Option B – Backup',
    tierKey: 'option-b',
    platform: 'x',
    routeNote: 'Backup redundancy route · Resilient high-trust delivery',
    placeholder: 'https://x.com/user/status/...',
  },
];

const QUANTITY_PRESETS = [100, 500, 1000, 5000];

/**
 * Formats a number as Nigerian Naira (₦) with two decimal places.
 */
function formatNaira(amount: number) {
  return (
    '₦' +
    Number(amount).toLocaleString('en-NG', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

/**
 * Generates a simulated unique order reference ID: SMM-XXXXXX
 */
function generateReferenceId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `SMM-${code}`;
}

/**
 * Authentic brand-colored inline SVG platform icon component.
 */
function PlatformIcon({ platform, size = 48, className = '' }: { platform: string; size?: number; className?: string }) {
  const reactId = useId();
  const safeId = reactId.replace(/:/g, '');
  const igGradId = `ig-grad-${safeId}`;

  const style = { width: `${size}px`, height: `${size}px` };

  if (platform === 'instagram') {
    return (
      <div
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl shadow-[0_6px_16px_-4px_rgba(15,23,42,0.18)] ${className}`}
        style={style}
        aria-hidden="true"
      >
        <svg viewBox="0 0 48 48" fill="none" className="h-full w-full">
          <defs>
            <linearGradient
              id={igGradId}
              x1="4"
              y1="44"
              x2="44"
              y2="4"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#F58529" />
              <stop offset="35%" stopColor="#DD2A7B" />
              <stop offset="70%" stopColor="#8134AF" />
              <stop offset="100%" stopColor="#515BD4" />
            </linearGradient>
          </defs>
          <rect width="48" height="48" rx="12" fill={`url(#${igGradId})`} />
          <rect
            x="11"
            y="11"
            width="26"
            height="26"
            rx="7.5"
            stroke="#FFFFFF"
            strokeWidth="2.8"
          />
          <circle cx="24" cy="24" r="6" stroke="#FFFFFF" strokeWidth="2.8" />
          <circle cx="31.5" cy="16.5" r="1.8" fill="#FFFFFF" />
        </svg>
      </div>
    );
  }

  if (platform === 'tiktok') {
    return (
      <div
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl shadow-[0_6px_16px_-4px_rgba(15,23,42,0.22)] ${className}`}
        style={style}
        aria-hidden="true"
      >
        <svg viewBox="0 0 48 48" fill="none" className="h-full w-full">
          <rect width="48" height="48" rx="12" fill="#010101" />
          <g transform="translate(-1.3, -1.2)">
            <path
              d="M27.8 11h3.7c.3 2.5 1.9 4.7 4.4 5.4v3.8c-1.7 0-3.2-.5-4.4-1.3v8.4c0 4.6-3.7 8.3-8.3 8.3-4.6 0-8.3-3.7-8.3-8.3s3.7-8.3 8.3-8.3c.4 0 .9 0 1.3.1v3.9c-.4-.1-.8-.2-1.3-.2-2.4 0-4.4 2-4.4 4.4 0 2.4 2 4.4 4.4 4.4 2.5 0 4.6-2 4.6-4.5V11z"
              fill="#25F4EE"
            />
          </g>
          <g transform="translate(1.3, 1.2)">
            <path
              d="M27.8 11h3.7c.3 2.5 1.9 4.7 4.4 5.4v3.8c-1.7 0-3.2-.5-4.4-1.3v8.4c0 4.6-3.7 8.3-8.3 8.3-4.6 0-8.3-3.7-8.3-8.3s3.7-8.3 8.3-8.3c.4 0 .9 0 1.3.1v3.9c-.4-.1-.8-.2-1.3-.2-2.4 0-4.4 2-4.4 4.4 0 2.4 2 4.4 4.4 4.4 2.5 0 4.6-2 4.6-4.5V11z"
              fill="#FE2C55"
            />
          </g>
          <path
            d="M27.8 11h3.7c.3 2.5 1.9 4.7 4.4 5.4v3.8c-1.7 0-3.2-.5-4.4-1.3v8.4c0 4.6-3.7 8.3-8.3 8.3-4.6 0-8.3-3.7-8.3-8.3s3.7-8.3 8.3-8.3c.4 0 .9 0 1.3.1v3.9c-.4-.1-.8-.2-1.3-.2-2.4 0-4.4 2-4.4 4.4 0 2.4 2 4.4 4.4 4.4 2.5 0 4.6-2 4.6-4.5V11z"
            fill="#FFFFFF"
          />
        </svg>
      </div>
    );
  }

  if (platform === 'youtube') {
    return (
      <div
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl shadow-[0_6px_16px_-4px_rgba(15,23,42,0.18)] ${className}`}
        style={style}
        aria-hidden="true"
      >
        <svg viewBox="0 0 48 48" fill="none" className="h-full w-full">
          <rect width="48" height="48" rx="12" fill="#FF0000" />
          <path
            d="M20.2 16.4c0-1.1 1.2-1.7 2.1-1.2l11.2 7.6c.8.5.8 1.8 0 2.3l-11.2 7.6c-.9.6-2.1-.1-2.1-1.2V16.4z"
            fill="#FFFFFF"
          />
        </svg>
      </div>
    );
  }

  // Twitter / X
  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl shadow-[0_6px_16px_-4px_rgba(15,23,42,0.22)] ${className}`}
      style={style}
      aria-hidden="true"
    >
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full">
        <rect width="48" height="48" rx="12" fill="#000000" />
        <path
          d="M26.9 21.6 35.8 11h-2.1l-7.7 9.2L19.8 11h-7.1l9.3 13.7-9.3 11.1h2.1l8.1-9.7 6.5 9.7h7.1l-9.6-14.2zm-2.9 3.4-.9-1.4-7.6-11.1h3.2l6.1 8.9.9 1.4 7.9 11.5h-3.2l-6.4-9.3z"
          fill="#FFFFFF"
        />
      </svg>
    </div>
  );
}

/**
 * Crisp tier pill badge differentiating Option A – Standard vs Option B – Backup.
 */
function TierBadge({ tier, tierKey }: { tier: string; tierKey: string }) {
  const isOptionA = tierKey === 'option-a';
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11.5px] font-bold leading-none tracking-[0.01em] ${
        isOptionA
          ? 'border-[#BFDBFE] bg-[#DBEAFE] text-[#2563EB]'
          : 'border-[#BFDBFE] bg-[#FFFFFF] text-[#0F172A]'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
          isOptionA ? 'bg-[#2563EB]' : 'bg-[#0F172A]'
        }`}
        aria-hidden="true"
      />
      {tier}
    </span>
  );
}

/**
 * Interactive pill tab filter bar with live item counts.
 */
function FilterBar({ activeFilter, onChange, counts, visibleCount, totalCount }: {
  activeFilter: string;
  onChange: (key: string) => void;
  counts: { all: number; optionA: number; optionB: number };
  visibleCount: number;
  totalCount: number;
}) {
  const tabs = [
    { key: 'all', label: 'All', count: counts.all },
    { key: 'option-a', label: 'Option A – Standard', count: counts.optionA },
    { key: 'option-b', label: 'Option B – Backup', count: counts.optionB },
  ];

  return (
    <div
      className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-[#BFDBFE]/70 pb-4"
      role="region"
      aria-label="Filter services by tier option"
    >
      <div
        className="flex flex-wrap items-center gap-2"
        role="tablist"
        aria-label="Service tier filters"
      >
        {tabs.map((tab) => {
          const isActive = activeFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(tab.key)}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 ${
                isActive
                  ? 'border-[#2563EB] bg-[#2563EB] text-[#FFFFFF] shadow-[0_6px_16px_-6px_rgba(37,99,235,0.55)]'
                  : 'border-[#BFDBFE] bg-[#FFFFFF] text-[#0F172A] hover:border-[#2563EB] hover:bg-[#DBEAFE]/60'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums transition-colors ${
                  isActive
                    ? 'bg-[#FFFFFF]/20 text-[#FFFFFF]'
                    : 'bg-[#DBEAFE] text-[#2563EB]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      <p
        className="text-sm font-medium text-[#0F172A]/65 tabular-nums"
        aria-live="polite"
      >
        Showing {visibleCount} of {totalCount} services
      </p>
    </div>
  );
}

/**
 * Equal-height service card component.
 */
function ServiceCard({ service, onOrder }: { service: typeof SERVICES[0]; onOrder: (svc: typeof SERVICES[0]) => void }) {
  return (
    <article className="group flex h-full flex-col rounded-2xl border border-[#BFDBFE] bg-[#FFFFFF] p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(37,99,235,0.14)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2563EB] hover:shadow-[0_6px_14px_rgba(15,23,42,0.05),0_20px_36px_-14px_rgba(37,99,235,0.26)]">
      {/* Header: Brand-colored icon + Service title */}
      <div className="mb-5 flex items-center gap-3.5">
        <PlatformIcon
          platform={service.platform}
          size={48}
          className="transition-transform duration-200 group-hover:scale-105"
        />
        <h2 className="text-[1.1rem] font-bold leading-snug tracking-[-0.02em] text-[#0F172A]">
          {service.name}
        </h2>
      </div>

      {/* Pinned Footer: Tier badge, Price per unit, and full-width Order CTA */}
      <div className="mt-auto flex flex-col gap-3.5 border-t border-[#DBEAFE] pt-4">
        <div className="flex items-center">
          <TierBadge tier={service.tier} tierKey={service.tierKey} />
        </div>

        <div className="flex items-baseline gap-2">
          <span className="text-[1.75rem] font-extrabold leading-none tracking-[-0.03em] text-[#0F172A] tabular-nums">
            {service.formatted}
          </span>
          <span className="text-xs font-semibold text-[#0F172A]/50">
            per unit
          </span>
        </div>

        <button
          type="button"
          onClick={() => onOrder(service)}
          aria-label={`Order ${service.name}`}
          className="mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#2563EB] bg-[#2563EB] px-4 text-sm font-bold text-[#FFFFFF] shadow-[0_1px_2px_rgba(15,23,42,0.06),0_6px_16px_-6px_rgba(37,99,235,0.45)] transition-all duration-200 hover:bg-[#2563EB]/90 hover:shadow-[0_6px_16px_-4px_rgba(37,99,235,0.55)] active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
        >
          <span>Order</span>
          <span
            className="inline-block transition-transform duration-200 group-hover:translate-x-1"
            aria-hidden="true"
          >
            →
          </span>
        </button>
      </div>
    </article>
  );
}

/**
 * Interactive Order Modal with live Naira total calculation.
 */
function OrderModal({ service, onClose }: { service: typeof SERVICES[0] | null; onClose: () => void }) {
  const [target, setTarget] = useState('');
  const [quantity, setQuantity] = useState<number | string>(100);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<any>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setTarget('');
    setQuantity(100);
    setError('');
    setReceipt(null);
    setCopied(false);
  }, [service?.id]);

  useEffect(() => {
    if (!service) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [service, onClose]);

  if (!service) return null;

  const numericQty = Number.isFinite(Number(quantity)) ? Math.max(0, Number(quantity)) : 0;
  const liveTotal = service.price * numericQty;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTarget = target.trim();
    if (!trimmedTarget) {
      setError('Please enter a valid profile handle or URL.');
      return;
    }
    if (numericQty < 10) {
      setError('Minimum order quantity is 10.');
      return;
    }

    setError('');
    setReceipt({
      refId: generateReferenceId(),
      serviceName: service.name,
      tier: service.tier,
      tierKey: service.tierKey,
      target: trimmedTarget,
      quantity: numericQty,
      total: formatNaira(liveTotal),
      status: 'Queued (Demo)',
    });
  };

  const handleCopyRef = async () => {
    if (!receipt) return;
    try {
      await navigator.clipboard.writeText(receipt.refId);
    } catch {
      const textArea = document.createElement('textarea');
      textArea.value = receipt.refId;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleReset = () => {
    setTarget('');
    setQuantity(100);
    setError('');
    setReceipt(null);
    setCopied(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative max-h-[90vh] w-full max-w-[490px] overflow-y-auto rounded-[20px] border border-[#BFDBFE] bg-[#FFFFFF] p-6 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.28)] sm:p-7">
        {!receipt ? (
          <>
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2
                  id="order-modal-title"
                  className="text-xl font-extrabold tracking-[-0.025em] text-[#0F172A]"
                >
                  Place starter order
                </h2>
                <p className="mt-1 text-sm text-[#0F172A]/65">
                  Configure your link and quantity for live pricing.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close order modal"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#BFDBFE] bg-[#FFFFFF] text-[#0F172A] transition-colors hover:border-[#2563EB] hover:bg-[#DBEAFE] hover:text-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {/* Selected Service Summary */}
            <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-[#BFDBFE] bg-[#DBEAFE]/35 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <PlatformIcon platform={service.platform} size={40} />
                <div className="min-w-0">
                  <div className="mb-1 text-sm font-bold text-[#0F172A]">
                    {service.name}
                  </div>
                  <TierBadge tier={service.tier} tierKey={service.tierKey} />
                  <p className="mt-1.5 text-xs text-[#0F172A]/65">
                    {service.routeNote}
                  </p>
                </div>
              </div>
              <div className="shrink-0 sm:text-right">
                <span className="block text-[10px] font-bold uppercase tracking-[0.06em] text-[#0F172A]/50">
                  Unit rate
                </span>
                <span className="text-lg font-extrabold tracking-[-0.02em] text-[#0F172A] tabular-nums">
                  {service.formatted}
                </span>
              </div>
            </div>

            <form onSubmit={handleSubmit} noValidate>
              {/* Target URL / Handle */}
              <div className="mb-4">
                <label
                  htmlFor="smm-target-input"
                  className="mb-1.5 block text-xs font-bold uppercase tracking-[0.04em] text-[#0F172A]"
                >
                  Target URL / Handle
                </label>
                <input
                  id="smm-target-input"
                  type="text"
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder={service.placeholder}
                  autoComplete="off"
                  className="h-11 w-full rounded-xl border border-[#BFDBFE] bg-[#FFFFFF] px-3.5 text-sm text-[#0F172A] placeholder:text-[#0F172A]/40 transition-all focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25"
                />
                {error && (
                  <p className="mt-1.5 text-xs font-semibold text-[#2563EB]" role="alert">
                    {error}
                  </p>
                )}
              </div>

              {/* Quantity Input + Preset Chips */}
              <div className="mb-5">
                <label
                  htmlFor="smm-qty-input"
                  className="mb-1.5 block text-xs font-bold uppercase tracking-[0.04em] text-[#0F172A]"
                >
                  Quantity (min 10)
                </label>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() =>
                      setQuantity((q) => Math.max(10, (Number(q) || 10) - (Number(q) <= 100 ? 10 : 50)))
                    }
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#BFDBFE] bg-[#FFFFFF] text-lg font-bold text-[#0F172A] transition-colors hover:border-[#2563EB] hover:bg-[#DBEAFE] hover:text-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    −
                  </button>
                  <input
                    id="smm-qty-input"
                    type="number"
                    min={10}
                    step={1}
                    value={quantity}
                    onChange={(e) => {
                      setQuantity(e.target.value);
                      if (error) setError('');
                    }}
                    onBlur={() => {
                      const parsed = parseInt(String(quantity), 10);
                      if (Number.isNaN(parsed) || parsed < 10) setQuantity(10);
                      else setQuantity(parsed);
                    }}
                    className="h-11 w-full rounded-xl border border-[#BFDBFE] bg-[#FFFFFF] px-3 text-center text-sm font-bold text-[#0F172A] tabular-nums transition-all focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25"
                  />
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() =>
                      setQuantity((q) => (Number(q) || 10) + (Number(q) < 100 ? 10 : 50))
                    }
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#BFDBFE] bg-[#FFFFFF] text-lg font-bold text-[#0F172A] transition-colors hover:border-[#2563EB] hover:bg-[#DBEAFE] hover:text-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    +
                  </button>
                </div>

                {/* Quick-Select Preset Chips */}
                <div
                  className="mt-2.5 flex flex-wrap gap-2"
                  role="group"
                  aria-label="Quick quantity presets"
                >
                  {QUANTITY_PRESETS.map((preset) => {
                    const isActive = Number(quantity) === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setQuantity(preset);
                          if (error) setError('');
                        }}
                        className={`rounded-full border px-3 py-1 text-xs font-bold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                          isActive
                            ? 'border-[#2563EB] bg-[#2563EB] text-[#FFFFFF]'
                            : 'border-[#BFDBFE] bg-[#FFFFFF] text-[#0F172A] hover:border-[#2563EB] hover:bg-[#DBEAFE]/60'
                        }`}
                      >
                        {preset.toLocaleString('en-NG')}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live Total Summary Panel */}
              <div className="mb-5 flex items-center justify-between gap-4 rounded-2xl border border-[#BFDBFE] bg-[#DBEAFE] px-4 py-3.5">
                <div>
                  <span className="block text-sm font-bold text-[#0F172A]">
                    Live total
                  </span>
                  <span className="text-xs font-medium text-[#0F172A]/70 tabular-nums">
                    {service.formatted} × {numericQty.toLocaleString('en-NG')}
                  </span>
                </div>
                <span className="text-2xl font-extrabold tracking-[-0.03em] text-[#2563EB] tabular-nums">
                  {formatNaira(liveTotal)}
                </span>
              </div>

              <div className="flex flex-col-reverse gap-2.5 sm:flex-row">
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-11 items-center justify-center rounded-xl border border-[#BFDBFE] bg-[#FFFFFF] px-5 text-sm font-semibold text-[#0F172A] transition-colors hover:border-[#2563EB] hover:bg-[#DBEAFE]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-[#2563EB] bg-[#2563EB] px-5 text-sm font-bold text-[#FFFFFF] shadow-[0_6px_16px_-6px_rgba(37,99,235,0.48)] transition-all hover:bg-[#2563EB]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                >
                  <span>Confirm starter order</span>
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            </form>
          </>
        ) : (
          /* Order Confirmation Receipt State */
          <div className="text-center">
            <div
              className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-[#BFDBFE] bg-[#DBEAFE] text-[#2563EB]"
              aria-hidden="true"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-7 w-7">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>
            <h2
              id="order-modal-title"
              className="text-xl font-extrabold tracking-[-0.025em] text-[#0F172A]"
            >
              Order confirmation receipt
            </h2>
            <p className="mx-auto mt-1 max-w-xs text-sm text-[#0F172A]/65">
              Your simulated starter SMM order has been queued with the reference below.
            </p>

            {/* Reference ID Pill + Copy Button */}
            <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-[#BFDBFE] bg-[#DBEAFE]/55 py-1.5 pl-4 pr-1.5">
              <span className="text-xs font-extrabold tracking-wide text-[#0F172A] tabular-nums">
                {receipt.refId}
              </span>
              <button
                type="button"
                onClick={handleCopyRef}
                className="rounded-full border border-[#BFDBFE] bg-[#FFFFFF] px-3 py-1 text-[11px] font-bold text-[#2563EB] transition-colors hover:border-[#2563EB] hover:bg-[#2563EB] hover:text-[#FFFFFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>

            {/* Receipt Breakdown */}
            <div className="mt-5 space-y-2.5 rounded-2xl border border-[#BFDBFE] bg-[#DBEAFE]/25 p-4 text-left text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#0F172A]/65">Service</span>
                <span className="font-bold text-[#0F172A] text-right">{receipt.serviceName}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#0F172A]/65">Tier</span>
                <TierBadge tier={receipt.tier} tierKey={receipt.tierKey} />
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-[#0F172A]/65 shrink-0">Target</span>
                <span className="font-semibold text-[#0F172A] break-all text-right">
                  {receipt.target}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#0F172A]/65">Quantity</span>
                <span className="font-bold text-[#0F172A] tabular-nums">
                  {receipt.quantity.toLocaleString('en-NG')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-[#BFDBFE]/70 pt-2.5">
                <span className="font-semibold text-[#0F172A]">Total</span>
                <span className="text-lg font-extrabold text-[#2563EB] tabular-nums">
                  {receipt.total}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#0F172A]/65">Status</span>
                <span className="rounded-full border border-[#BFDBFE] bg-[#DBEAFE] px-2.5 py-0.5 text-[11px] font-bold text-[#2563EB]">
                  {receipt.status}
                </span>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex h-11 flex-1 items-center justify-center rounded-xl border border-[#BFDBFE] bg-[#FFFFFF] px-4 text-sm font-semibold text-[#0F172A] transition-colors hover:border-[#2563EB] hover:bg-[#DBEAFE]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                Place another order
              </button>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-11 flex-1 items-center justify-center rounded-xl border border-[#2563EB] bg-[#2563EB] px-4 text-sm font-bold text-[#FFFFFF] transition-colors hover:bg-[#2563EB]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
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

/**
 * Side-by-side "View all →" Comparison Modal across all 4 starter services.
 */
function ComparisonModal({ isOpen, services, onClose, onSelectOrder }: {
  isOpen: boolean;
  services: typeof SERVICES;
  onClose: () => void;
  onSelectOrder: (svc: typeof SERVICES[0]) => void;
}) {
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="compare-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-[20px] border border-[#BFDBFE] bg-[#FFFFFF] p-6 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.28)] sm:p-7">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2
              id="compare-modal-title"
              className="text-xl font-extrabold tracking-[-0.025em] text-[#0F172A]"
            >
              Compare all starter SMM services
            </h2>
            <p className="mt-1 text-sm text-[#0F172A]/65">
              Option A – Standard (direct routes) vs Option B – Backup (redundancy failover routes).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comparison modal"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#BFDBFE] bg-[#FFFFFF] text-[#0F172A] transition-colors hover:border-[#2563EB] hover:bg-[#DBEAFE] hover:text-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="w-full overflow-x-auto rounded-2xl border border-[#BFDBFE]">
          <table className="w-full min-w-[640px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[#BFDBFE] bg-[#DBEAFE]/55 text-[11px] font-bold uppercase tracking-[0.06em] text-[#0F172A]/70">
                <th className="px-4 py-3.5">Platform</th>
                <th className="px-4 py-3.5">Tier</th>
                <th className="px-4 py-3.5">Route Notes</th>
                <th className="px-4 py-3.5">Unit Rate</th>
                <th className="px-4 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#BFDBFE]/60 bg-[#FFFFFF] text-sm">
              {services.map((service) => (
                <tr
                  key={service.id}
                  className="transition-colors hover:bg-[#DBEAFE]/25"
                >
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-3">
                      <PlatformIcon platform={service.platform} size={36} />
                      <span className="font-bold text-[#0F172A]">
                        {service.name}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <TierBadge tier={service.tier} tierKey={service.tierKey} />
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[#0F172A]/70">
                    {service.routeNote}
                  </td>
                  <td className="px-4 py-3.5 font-extrabold text-[#0F172A] tabular-nums">
                    {service.formatted}
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => onSelectOrder(service)}
                      className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#2563EB] bg-[#2563EB] px-3.5 text-xs font-bold text-[#FFFFFF] transition-colors hover:bg-[#2563EB]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                    >
                      <span>Order</span>
                      <span aria-hidden="true">→</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/**
 * Main Social Media Growth component.
 */
export function SocialMediaGrowth() {
  const [activeFilter, setActiveFilter] = useState('all');
  const [selectedService, setSelectedService] = useState<typeof SERVICES[0] | null>(null);
  const [isCompareOpen, setIsCompareOpen] = useState(false);

  const counts = useMemo(
    () => ({
      all: SERVICES.length,
      optionA: SERVICES.filter((s) => s.tierKey === 'option-a').length,
      optionB: SERVICES.filter((s) => s.tierKey === 'option-b').length,
    }),
    []
  );

  const filteredServices = useMemo(() => {
    if (activeFilter === 'all') return SERVICES;
    return SERVICES.filter((s) => s.tierKey === activeFilter);
  }, [activeFilter]);

  const handleOrderFromCompare = (service: typeof SERVICES[0]) => {
    setIsCompareOpen(false);
    setSelectedService(service);
  };

  return (
    <div
      className="relative w-full bg-[#FFFFFF] text-[#0F172A] antialiased"
      style={{
        fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
    >
      {/* Subtle radial ambient #DBEAFE wash */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 80% 50% at 50% -10%, rgba(219,234,254,0.75) 0%, rgba(219,234,254,0.18) 45%, rgba(255,255,255,0) 76%)',
        }}
        aria-hidden="true"
      />

      <main className="relative z-10 mx-auto max-w-6xl px-5 py-14 sm:px-6 sm:py-20 lg:px-8">
        {/* Text-only Eyebrow Pill */}
        <div className="mb-4 inline-flex items-center rounded-full border border-[#BFDBFE] bg-[#DBEAFE] px-3.5 py-1.5 text-xs font-bold tracking-[0.01em] text-[#2563EB]">
          Starter SMM
        </div>

        {/* Section Header */}
        <header className="mb-7 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <div className="max-w-xl">
            <h1 className="text-[2.1rem] font-extrabold leading-[1.12] tracking-[-0.035em] text-[#0F172A] sm:text-[2.65rem]">
              Social media growth
            </h1>
            <p className="mt-2.5 text-[0.98rem] leading-relaxed text-[#0F172A]/65">
              Starter SMM highlights. Option A – Standard, Option B – Backup.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setIsCompareOpen(true)}
            className="group inline-flex shrink-0 items-center gap-1.5 rounded-full border border-transparent px-3.5 py-2 text-sm font-bold text-[#2563EB] transition-all hover:border-[#BFDBFE] hover:bg-[#DBEAFE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <span className="group-hover:underline group-hover:underline-offset-4">
              View all
            </span>
            <span
              className="inline-block transition-transform duration-200 group-hover:translate-x-1"
              aria-hidden="true"
            >
              →
            </span>
          </button>
        </header>

        {/* Tier Filter Bar */}
        <FilterBar
          activeFilter={activeFilter}
          onChange={setActiveFilter}
          counts={counts}
          visibleCount={filteredServices.length}
          totalCount={SERVICES.length}
        />

        {/* Responsive Equal-Height Card Grid */}
        <div className="grid grid-cols-1 items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {filteredServices.map((service) => (
            <ServiceCard
              key={service.id}
              service={service}
              onOrder={(svc) => setSelectedService(svc)}
            />
          ))}
        </div>
      </main>

      {/* Order Modal */}
      <OrderModal
        service={selectedService}
        onClose={() => setSelectedService(null)}
      />

      {/* Side-by-Side Comparison Modal */}
      <ComparisonModal
        isOpen={isCompareOpen}
        services={SERVICES}
        onClose={() => setIsCompareOpen(false)}
        onSelectOrder={handleOrderFromCompare}
      />
    </div>
  );
}
