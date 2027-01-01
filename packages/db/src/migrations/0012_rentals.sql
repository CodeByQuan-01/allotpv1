-- Phase 4b: Long-term number rentals (docs/05 §"Long-Term Number Rentals",
-- docs/06 §rental pricing rules).
--
-- rentals: one row per purchased rental number. Pricing snapshot columns
-- mirror `orders` (immutable after creation — rule changes never mutate past
-- rows). Per-product refund metadata (is_refundable / refund_within_hours /
-- refund_min_days) is MANDATORY to persist per docs/05.
--
-- rental_messages: APPEND-ONLY inbox (never UPDATE/DELETE a stored SMS —
-- app convention; fix mistakes with new rows). otp_code is extracted
-- LOCALLY from raw_sms (rental.sms webhooks carry full_sms only).
--
-- PII: phone_number + raw_sms are stored per the 30-day retention policy.
-- TODO(retention): purge/mask job after 30 days (out of scope for Phase 4b).

-- 1) rentals — purchased long-term rental numbers.
CREATE TABLE IF NOT EXISTS rentals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES "user"(id),
  status TEXT NOT NULL DEFAULT 'pending', -- pending | active | expired | cancelled | refunded | needs_reconcile
  -- Product/provider mapping (INTERNAL — NEVER shown to customer surfaces)
  upstream_provider TEXT NOT NULL DEFAULT 'smspool', -- smspool (launch) | herosms (future backup)
  product_id TEXT NOT NULL, -- rental product id from the provider catalog
  product_type SMALLINT NOT NULL DEFAULT 0, -- 0 = non-extendable, 1 = extendable
  service_id TEXT, -- service/app id (required for multi-service products)
  service_name TEXT, -- customer-facing service name (e.g. "Telegram")
  upstream_order_id TEXT, -- SMSPool rental_code (NULL until provisioning succeeds)
  phone_number TEXT, -- PII — mask/purge after 30-day retention TTL (TODO above)
  -- Duration (days)
  days INTEGER NOT NULL, -- purchased duration
  extended_days INTEGER NOT NULL DEFAULT 0, -- cumulative extension days
  -- Customer pricing snapshot (integer kobo, never mutated after creation)
  upstream_currency TEXT NOT NULL DEFAULT 'usd',
  upstream_cost_minor BIGINT NOT NULL, -- integer USD cents (purchase cost)
  fx_rate_micro_ngn BIGINT NOT NULL,
  spread_bps INTEGER NOT NULL DEFAULT 1200,
  pricing_tier TEXT NOT NULL, -- standard | premium
  pricing_rule_id TEXT REFERENCES pricing_rules(id),
  flat_fee_kobo BIGINT NOT NULL,
  markup_bps INTEGER NOT NULL,
  landed_cost_kobo BIGINT NOT NULL,
  charged_kobo BIGINT NOT NULL, -- purchase charge (immutable)
  extension_charged_kobo BIGINT NOT NULL DEFAULT 0, -- cumulative extension charges
  -- In-flight extension intent (set when an extension hold is placed; cleared
  -- on capture/release; lets the worker reconcile a timed-out extension so a
  -- stranded hold can never leak). NOT part of the immutable snapshot.
  pending_extension_days INTEGER NOT NULL DEFAULT 0,
  pending_extension_kobo BIGINT NOT NULL DEFAULT 0,
  -- Per-product refund metadata (MANDATORY — docs/05 Ledger & Billing Rules)
  is_refundable SMALLINT NOT NULL DEFAULT 0, -- 0 | 1
  refund_within_hours INTEGER NOT NULL DEFAULT 0,
  refund_min_days INTEGER NOT NULL DEFAULT 0,
  -- Lifecycle
  expires_at TIMESTAMP WITH TIME ZONE,
  reminder_sent_48h BOOLEAN NOT NULL DEFAULT FALSE, -- renewal notice fired once
  reminder_sent_24h BOOLEAN NOT NULL DEFAULT FALSE,
  -- Client idempotency (exact-once purchase replay within 24h window)
  idempotency_key TEXT,
  -- Refund / reconciliation
  refunded_kobo BIGINT,
  reason_code TEXT, -- user_canceled | provider_error | out_of_stock | price_guard_exceeded | ...
  needs_reconcile BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

-- Hot paths: user rental list, worker expiry sweep, webhook lookup by code.
CREATE INDEX IF NOT EXISTS idx_rentals_user_status ON rentals(user_id, status);
CREATE INDEX IF NOT EXISTS idx_rentals_status_expires ON rentals(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_rentals_upstream_order ON rentals(upstream_provider, upstream_order_id);
-- Idempotent purchase replays: one row per (user, client key). NULL keys
-- (no header sent) never collide — partial index.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_rentals_user_idempotency
  ON rentals(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 2) rental_messages — append-only SMS inbox per rental.
CREATE TABLE IF NOT EXISTS rental_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rental_id UUID NOT NULL REFERENCES rentals(id),
  upstream_message_id TEXT NOT NULL UNIQUE, -- SMSPool message ID, or evt:<webhook event_id>
  raw_sms TEXT NOT NULL, -- full_sms exactly as received (append-only)
  otp_code TEXT, -- locally extracted via regex (nullable)
  received_at TIMESTAMP WITH TIME ZONE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rental_messages_rental ON rental_messages(rental_id, received_at);