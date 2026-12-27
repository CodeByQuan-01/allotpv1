-- Phase 2: Better Auth tables + user columns (email/password, twoFactor, admin role)

-- 1) Rename `users` -> "user" (Better Auth singular table name)
ALTER TABLE IF EXISTS users RENAME TO "user";

-- 2) Rename existing columns to camelCase (Better Auth convention)
ALTER TABLE "user" RENAME COLUMN email_verified TO "emailVerified";
ALTER TABLE "user" RENAME COLUMN created_at TO "createdAt";

-- 3) Add Better Auth columns to "user" (updatedAt is added fresh)
ALTER TABLE "user"
  ADD COLUMN IF NOT EXISTS name TEXT,
  ADD COLUMN IF NOT EXISTS image TEXT,
  ADD COLUMN IF NOT EXISTS password TEXT,
  ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'user' NOT NULL,
  ADD COLUMN IF NOT EXISTS "twoFactorEnabled" BOOLEAN DEFAULT FALSE NOT NULL,
  ADD COLUMN IF NOT EXISTS "twoFactorSecret" TEXT,
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL;

-- 4) Link wallets to user (NOT VALID: skip checking pre-existing orphaned rows)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'wallets_user_id_fkey'
  ) THEN
    ALTER TABLE wallets
      ADD CONSTRAINT wallets_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES "user"(id) NOT VALID;
  END IF;
END $$;

-- 5) session
CREATE TABLE IF NOT EXISTS session (
  id TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "user"(id),
  "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL,
  token TEXT NOT NULL UNIQUE,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "activeOrganizationId" TEXT,
  "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  "updatedAt" TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 6) account
CREATE TABLE IF NOT EXISTS account (
  id TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "user"(id),
  "accountId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "accessToken" TEXT,
  "refreshToken" TEXT,
  "accessTokenExpiresAt" TIMESTAMP WITH TIME ZONE,
  "refreshTokenExpiresAt" TIMESTAMP WITH TIME ZONE,
  scope TEXT,
  "idToken" TEXT,
  password TEXT,
  "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  "updatedAt" TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 7) verification
CREATE TABLE IF NOT EXISTS verification (
  id TEXT PRIMARY KEY,
  "userId" TEXT REFERENCES "user"(id),
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL,
  "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  "updatedAt" TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 8) twoFactor (twoFactor plugin)
CREATE TABLE IF NOT EXISTS "twoFactor" (
  id TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "user"(id),
  secret TEXT NOT NULL,
  "backupCodes" TEXT NOT NULL, -- JSON array string
  verified BOOLEAN DEFAULT TRUE NOT NULL,
  "failedVerificationCount" INTEGER DEFAULT 0 NOT NULL,
  "lockedUntil" TIMESTAMP WITH TIME ZONE,
  "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  "updatedAt" TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 9) twoFactorBackupCodes (twoFactor plugin)
CREATE TABLE IF NOT EXISTS "twoFactorBackupCodes" (
  id TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "user"(id),
  code TEXT NOT NULL,
  used BOOLEAN DEFAULT FALSE NOT NULL,
  "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
