-- 0014_orders_sweeper_index.sql
-- P1-8 (backend perf audit): partial index for the stuck-pending TTL
-- sweeper in poll-orders (status IN pending/canceling AND created_at <
-- cutoff, oldest first). Partial = tiny (only unsettled orders) and
-- exactly matches the sweeper's predicate.

CREATE INDEX IF NOT EXISTS idx_orders_pending_created
  ON orders (created_at)
  WHERE status IN ('pending', 'canceling');
