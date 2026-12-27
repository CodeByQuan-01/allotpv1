-- Phase 4: OTP order provider columns, provider balances, failover audit

-- 1) Extend orders with upstream provider tracking (snake_case, matching 0001)
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS upstream_provider TEXT, -- herosms | tigersms | smspool
  ADD COLUMN IF NOT EXISTS upstream_order_id TEXT,
  ADD COLUMN IF NOT EXISTS phone_number TEXT, -- masked/purged after 30-day retention TTL
  ADD COLUMN IF NOT EXISTS otp_code TEXT, -- masked/purged after 30-day retention TTL
  ADD COLUMN IF NOT EXISTS reason_code TEXT, -- no_sms_received | otp_expired | user_canceled | provider_error | out_of_stock | price_guard_exceeded | ...
  ADD COLUMN IF NOT EXISTS needs_reconcile BOOLEAN DEFAULT FALSE NOT NULL,
  ADD COLUMN IF NOT EXISTS dispatched_at TIMESTAMP WITH TIME ZONE;

-- 2) provider_balances — polled every 10 min in apps/worker
CREATE TABLE IF NOT EXISTS provider_balances (
  provider TEXT PRIMARY KEY, -- herosms | tigersms | smspool | jap | morethanpanel
  currency TEXT NOT NULL, -- usd
  balance_minor BIGINT NOT NULL, -- integer cents for OTP; micro-USD (1e6) for SMM
  fetched_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

-- 3) failover_audit_events — logged on every pre-dispatch failover hop
CREATE TABLE IF NOT EXISTS failover_audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID,
  from_provider TEXT NOT NULL,
  to_provider TEXT NOT NULL,
  reason TEXT NOT NULL, -- insufficient_balance | circuit_breaker_cooldown | stale_balance | pre_order_refusal
  detail JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_failover_audit_order ON failover_audit_events(order_id);
CREATE INDEX IF NOT EXISTS idx_failover_audit_created ON failover_audit_events(created_at);
