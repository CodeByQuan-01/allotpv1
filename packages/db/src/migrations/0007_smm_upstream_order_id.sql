-- Phase 5: store the panel's numeric order ID on smm_orders for batch polling.
-- action=add returns { order: <number> }; poll-smorders batches these IDs
-- (up to 100) via action=status orders=ID1,ID2,...

ALTER TABLE smm_orders
  ADD COLUMN IF NOT EXISTS upstream_order_id BIGINT;

CREATE INDEX IF NOT EXISTS idx_smm_orders_upstream ON smm_orders(upstream_order_id);
