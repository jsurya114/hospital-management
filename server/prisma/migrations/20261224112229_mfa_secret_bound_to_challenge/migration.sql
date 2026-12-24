-- AlterTable
ALTER TABLE "MfaChallenge" ADD COLUMN     "pendingSecretEnc" TEXT;

-- Pending secrets used to live on the user and could be shared between logins. Drop any that exist.
UPDATE "User" SET "mfaSecretEnc" = NULL WHERE "mfaEnabledAt" IS NULL;
DELETE FROM "MfaChallenge";
