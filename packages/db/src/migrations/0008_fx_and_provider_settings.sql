-- Phase 6: FX settings + provider toggles for Overwatch

-- 1) fx_rates — USD→NGN rate pipeline state (single active row per currency pair)
--    effective_fx_micro_ngn = manual_override_micro_ngn
--      ?? divCeil(base_rate_micro_ngn * (10000 + spread_bps), 10000)
CREATE TABLE IF NOT EXISTS fx_rates (
  id TEXT PRIMARY KEY DEFAULT 'usd_ngn', -- currency pair key
  base_rate_micro_ngn BIGINT NOT NULL, -- official/NFEM rate in micro-NGN per USD
  spread_bps INTEGER NOT NULL DEFAULT 1200, -- +12% default (parallel-market gap)
  manual_override_micro_ngn BIGINT, -- if set, bypasses base+spread
  source TEXT, -- exchangerate-api | jsdelivr | cloudflare | frankfurter | manual
  fetched_at TIMESTAMP WITH TIME ZONE,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

-- 2) provider_settings — runtime enable/disable + mode override for Overwatch toggles
CREATE TABLE IF NOT EXISTS provider_settings (
  provider TEXT PRIMARY KEY, -- herosms | tigersms | smspool | jap | morethanpanel
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  mode_override TEXT, -- mock | live_test | live (null = use env PROVIDER_MODE_<NAME>)
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

-- Seed all five providers as enabled
INSERT INTO provider_settings (provider, is_enabled) VALUES
  ('herosms', TRUE),
  ('tigersms', TRUE),
  ('smspool', TRUE),
  ('jap', TRUE),
  ('morethanpanel', TRUE)
ON CONFLICT (provider) DO NOTHING;
