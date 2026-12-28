-- Fix #1: better-auth admin plugin required columns (schema mismatch → 500s)
-- Additive only — no data changes.

-- user: banned / banReason / banExpires
ALTER TABLE "user"
  ADD COLUMN IF NOT EXISTS banned BOOLEAN DEFAULT FALSE NOT NULL,
  ADD COLUMN IF NOT EXISTS "banReason" TEXT,
  ADD COLUMN IF NOT EXISTS "banExpires" TIMESTAMP WITH TIME ZONE;

-- session: impersonatedBy
ALTER TABLE session
  ADD COLUMN IF NOT EXISTS "impersonatedBy" TEXT;
