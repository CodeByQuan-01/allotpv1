-- Phase 5: SMM orders, service ID mapping (per-provider), curated Default allowlist

-- 1) smm_services — explicit per-provider ID mappings + curated allowlist.
--    Numeric service IDs do NOT match between JAP and MoreThanPanel.
--    v1 restricted strictly to type === "Default".
CREATE TABLE IF NOT EXISTS smm_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL, -- e.g. "instagram_followers"
  metric TEXT NOT NULL, -- e.g. "followers", "likes"
  service_name TEXT NOT NULL, -- customer-facing (anonymized tier label derived elsewhere)
  type TEXT NOT NULL DEFAULT 'Default', -- restrict v1 to "Default"
  jap_service_id INTEGER, -- JAP (SMM-A) numeric service ID
  morethanpanel_service_id INTEGER, -- MoreThanPanel (SMM-B) numeric service ID
  min INTEGER,
  max INTEGER,
  refill BOOLEAN NOT NULL DEFAULT FALSE,
  cancel BOOLEAN NOT NULL DEFAULT FALSE,
  rate_micro_usd BIGINT, -- cached rate per 1,000 units (micro-USD, 1e6 scale)
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_smm_services_metric ON smm_services(metric);
CREATE INDEX IF NOT EXISTS idx_smm_services_active ON smm_services(is_active);

-- 2) smm_orders — SMM order rows with pricing snapshot + SMM-specific fields.
--    Micro-USD scale for upstream costs (1e6 integer). Integer kobo for customer charges.
CREATE TABLE IF NOT EXISTS smm_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES "user"(id),
  status TEXT NOT NULL DEFAULT 'pending', -- pending | in_progress | processing | completed | partial | canceled | needs_reconcile
  -- Internal provider mapping (NEVER shown to customer)
  provider TEXT, -- jap | morethanpanel
  service_id INTEGER, -- provider-specific numeric service ID
  smm_service_id UUID REFERENCES smm_services(id),
  metric TEXT NOT NULL,
  link TEXT NOT NULL, -- raw target URL
  link_normalized TEXT NOT NULL, -- normalized URL for overlap checks
  quantity BIGINT NOT NULL,
  -- Upstream cost (micro-USD, 1e6 integer scale — never floats)
  rate_micro_usd BIGINT NOT NULL,
  charge_micro_usd BIGINT, -- actual charge reported by panel (micro-USD)
  start_count BIGINT,
  remains BIGINT,
  -- Customer pricing snapshot (integer kobo, never mutated after creation)
  upstream_currency TEXT NOT NULL DEFAULT 'usd',
  fx_rate_micro_ngn BIGINT NOT NULL,
  spread_bps INTEGER NOT NULL DEFAULT 1200,
  pricing_tier TEXT NOT NULL, -- standard | premium | override
  pricing_rule_id TEXT REFERENCES pricing_rules(id),
  flat_fee_kobo BIGINT NOT NULL,
  markup_bps INTEGER NOT NULL,
  landed_cost_kobo BIGINT NOT NULL,
  charged_kobo BIGINT NOT NULL,
  -- Refund / reconciliation
  reason_code TEXT, -- smm_canceled | smm_partial | ...
  needs_reconcile BOOLEAN NOT NULL DEFAULT FALSE,
  refunded_kobo BIGINT, -- partial refund amount (integer kobo)
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_smm_orders_user ON smm_orders(user_id);
CREATE INDEX IF NOT EXISTS idx_smm_orders_status ON smm_orders(status);
CREATE INDEX IF NOT EXISTS idx_smm_orders_overlap ON smm_orders(link_normalized, metric, status);
