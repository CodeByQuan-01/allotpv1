-- 0015_worker_heartbeats.sql
-- Worker liveness infrastructure: each poller loop UPSERTs a heartbeat row
-- (write-throttled to ~30s per loop by the worker). Read by
-- GET /api/overwatch/health (per-loop freshness); the worker optionally
-- mirrors liveness to external dead-man switches (Uptime Kuma push monitors
-- / healthchecks.io) via HEARTBEAT_PINGS.
--
-- UPSERTed by design — operational state, not ledger data.

CREATE TABLE IF NOT EXISTS worker_heartbeats (
  "loop" TEXT PRIMARY KEY,
  last_run_at TIMESTAMP NOT NULL,
  last_status TEXT NOT NULL DEFAULT 'ok',
  last_error TEXT,
  run_count BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
