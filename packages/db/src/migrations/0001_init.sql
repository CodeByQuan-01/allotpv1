-- Phase 1: append-only kobo ledger, wallets, orders, pricing_rules, idempotency keys

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  email_verified TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE TABLE wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL UNIQUE,
  available_kobo BIGINT NOT NULL DEFAULT 0,
  held_kobo BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE TABLE ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id UUID NOT NULL REFERENCES wallets(id),
  type TEXT NOT NULL, -- deposit | hold | capture | release | refund | adjustment
  amount_kobo BIGINT NOT NULL,
  reason_code TEXT,
  reference_id TEXT,
  reference_type TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

-- ledger_entries is append-only. Enforce via comment; application never UPDATEs/DELETEs.
-- Entry types: deposit, hold, capture, release, refund, adjustment.

CREATE TABLE pricing_rules (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL, -- otp | rental | smm
  tier TEXT NOT NULL, -- standard | premium
  service_key TEXT,
  country_code TEXT,
  flat_fee_kobo BIGINT NOT NULL,
  markup_bps INTEGER NOT NULL,
  rounding_step_kobo BIGINT NOT NULL,
  fixed_override_kobo BIGINT,
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

-- Default seeded pricing rules (all editable live in Overwatch)
INSERT INTO pricing_rules (id, category, tier, service_key, country_code, flat_fee_kobo, markup_bps, rounding_step_kobo, fixed_override_kobo, is_active, updated_at) VALUES
  ('otp-standard', 'otp', 'standard', NULL, NULL, 40000, 5000, 5000, NULL, 1, NOW()),
  ('otp-premium', 'otp', 'premium', NULL, NULL, 70000, 6000, 10000, NULL, 1, NOW()),
  ('rental-standard', 'rental', 'standard', NULL, NULL, 50000, 3500, 10000, NULL, 1, NOW()),
  ('rental-premium', 'rental', 'premium', NULL, NULL, 100000, 4500, 10000, NULL, 1, NOW()),
  ('smm-standard', 'smm', 'standard', NULL, NULL, 10000, 4000, 1000, NULL, 1, NOW()),
  ('smm-premium', 'smm', 'premium', NULL, NULL, 25000, 5500, 5000, NULL, 1, NOW());

CREATE TABLE orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | received | captured | released | refunded | expired | cancelled
  -- Pricing snapshot (never mutated after creation)
  upstream_currency TEXT NOT NULL DEFAULT 'usd',
  upstream_cost_minor BIGINT NOT NULL,
  fx_rate_micro_ngn BIGINT NOT NULL,
  spread_bps INTEGER NOT NULL DEFAULT 1200,
  pricing_tier TEXT NOT NULL, -- standard | premium | override
  pricing_rule_id TEXT REFERENCES pricing_rules(id),
  flat_fee_kobo BIGINT NOT NULL,
  markup_bps INTEGER NOT NULL,
  landed_cost_kobo BIGINT NOT NULL,
  charged_kobo BIGINT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE TABLE idempotency_keys (
  key TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | processed | failed
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  processed_at TIMESTAMP WITH TIME ZONE
);
