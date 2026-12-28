-- Fix: user.emailVerified must be BOOLEAN (better-auth user model), not TIMESTAMP.
-- Convert existing column: any non-null timestamp → true (was verified), null → false.
-- NOTE: column name is quoted camelCase "emailVerified" (created that way in 0002).

ALTER TABLE "user"
  ALTER COLUMN "emailVerified" TYPE BOOLEAN
  USING ("emailVerified" IS NOT NULL);

ALTER TABLE "user"
  ALTER COLUMN "emailVerified" SET DEFAULT false;

ALTER TABLE "user"
  ALTER COLUMN "emailVerified" SET NOT NULL;
