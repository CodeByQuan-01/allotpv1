-- Phase 4/5: OTP service catalog — maps a customer-facing app to each
-- provider's service ID + the upstream cost used for pricing.
--
-- Service IDs DIFFER per provider (HeroSMS / Tiger SMS / SMSPool each have
-- their own catalog), so we store all three. The waterfall uses the right one
-- per tier at dispatch time.
--
-- NOTE: rows are CURATED — Quan fills real provider service IDs in Overwatch
-- before going live. Seed rows below are structural examples only.

CREATE TABLE IF NOT EXISTS otp_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_key TEXT NOT NULL UNIQUE, -- e.g. "whatsapp", "telegram"
  display_name TEXT NOT NULL, -- customer-facing app name
  country_code INTEGER NOT NULL DEFAULT 0, -- numeric country (234 = NG); 0 = any/auto
  tier TEXT NOT NULL DEFAULT 'standard', -- standard | premium (pricing tier)
  herosms_service_id TEXT, -- HeroSMS (OTP-A) service id
  tigersms_service_id TEXT, -- Tiger SMS (OTP-B) service id
  smspool_service TEXT, -- SMSPool (OTP-C) service name
  upstream_cost_cents INTEGER NOT NULL, -- upstream cost in integer USD cents (for pricing)
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_otp_services_active ON otp_services(is_active);
