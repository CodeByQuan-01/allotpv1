-- Phase 3: Deposits table for Bachs checkout tracking

CREATE TABLE IF NOT EXISTS deposits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId" TEXT NOT NULL REFERENCES "user"(id),
  "amountKobo" BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | succeeded | failed | expired | underpaid
  "bachsCheckoutId" TEXT, -- Bachs checkout session ID
  "bachsEventId" TEXT, -- Last processed event ID (evt_...)
  "gatewayFeeKobo" BIGINT, -- Fee reported by Bachs in webhook
  "paymentMethodType" TEXT, -- NGN_BANK_TRANSFER | NGN_OPAY
  "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  "updatedAt" TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  "expiresAt" TIMESTAMP WITH TIME ZONE, -- Checkout expiry (30 min from creation)
  CONSTRAINT deposits_amount_positive CHECK ("amountKobo" > 0)
);

CREATE INDEX IF NOT EXISTS idx_deposits_user_id ON deposits("userId");
CREATE INDEX IF NOT EXISTS idx_deposits_status ON deposits(status);
CREATE INDEX IF NOT EXISTS idx_deposits_bachs_checkout ON deposits("bachsCheckoutId");

-- Idempotency: unique constraint on bachsEventId to deduplicate webhook deliveries
CREATE UNIQUE INDEX IF NOT EXISTS idx_deposits_bachs_event_unique 
  ON deposits("bachsEventId") 
  WHERE "bachsEventId" IS NOT NULL;
