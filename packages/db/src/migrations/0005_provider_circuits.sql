-- Phase 4: provider circuit breaker state (Postgres-authoritative per Redis-ephemerality rule)

CREATE TABLE IF NOT EXISTS provider_circuits (
  provider TEXT PRIMARY KEY, -- herosms | tigersms | smspool | jap | morethanpanel
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  cooldown_until TIMESTAMP WITH TIME ZONE,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);
