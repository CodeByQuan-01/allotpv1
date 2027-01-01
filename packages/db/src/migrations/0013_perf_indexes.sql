-- 0013_perf_indexes.sql
-- P0-3 (backend perf audit): indexes for the hot query paths. Without these,
-- every 5s poller tick, every provider webhook lookup, and every user order
-- list seq-scans `orders` (and friends) — cost grows linearly with table size.
--
-- Plain CREATE INDEX (NOT CONCURRENTLY): scripts/migrate.mjs wraps each file
-- in BEGIN/COMMIT, and these run at deploy time against small tables.
-- IF NOT EXISTS keeps the migration re-runnable.

-- orders:
--   idx_orders_user_created    → GET /api/orders (user history, newest first)
--   idx_orders_provider_status → poll-orders per-provider pending sweeps
--   idx_orders_upstream        → webhook lookups by (provider, upstream order id)
CREATE INDEX IF NOT EXISTS idx_orders_user_created
  ON orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_provider_status
  ON orders (upstream_provider, status);
CREATE INDEX IF NOT EXISTS idx_orders_upstream
  ON orders (upstream_provider, upstream_order_id);

-- ledger_entries: wallet history / invariant queries (wallet_id, newest first)
CREATE INDEX IF NOT EXISTS idx_ledger_wallet_created
  ON ledger_entries (wallet_id, created_at DESC);

-- deposits: reconcile-deposits sweep (pending AND past checkout expiry)
CREATE INDEX IF NOT EXISTS idx_deposits_pending_expiry
  ON deposits (status, "expiresAt");

-- better-auth: session revoke/list + verification lookup
CREATE INDEX IF NOT EXISTS idx_session_user
  ON session ("userId");
CREATE INDEX IF NOT EXISTS idx_verification_identifier
  ON verification (identifier);
