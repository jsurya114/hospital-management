-- Email one-time codes replace authenticator-app MFA.
-- The MfaReset table is kept on purpose, so the history of earlier resets is not lost.

-- Old challenges only live 5 minutes and belong to the old flow, so they are not carried over.
DELETE FROM "MfaChallenge";

ALTER TABLE "MfaChallenge" RENAME TO "LoginChallenge";
ALTER TABLE "LoginChallenge" RENAME CONSTRAINT "MfaChallenge_pkey" TO "LoginChallenge_pkey";
ALTER TABLE "LoginChallenge" RENAME CONSTRAINT "MfaChallenge_userId_fkey" TO "LoginChallenge_userId_fkey";
ALTER INDEX "MfaChallenge_tokenHash_key" RENAME TO "LoginChallenge_tokenHash_key";
ALTER INDEX "MfaChallenge_userId_idx" RENAME TO "LoginChallenge_userId_idx";
ALTER INDEX "MfaChallenge_expiresAt_idx" RENAME TO "LoginChallenge_expiresAt_idx";

ALTER TABLE "LoginChallenge"
  DROP COLUMN "pendingSecretEnc",
  ADD COLUMN "codeHash" TEXT NOT NULL,
  ADD COLUMN "codeSentAt" TIMESTAMP(3) NOT NULL,
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "resendCount" INTEGER NOT NULL DEFAULT 0;

-- Authenticator secrets and recovery codes are no longer used.
DROP TABLE "RecoveryCode";
ALTER TABLE "User"
  DROP COLUMN "mfaSecretEnc",
  DROP COLUMN "mfaEnabledAt",
  DROP COLUMN "mfaLastStep";

-- CreateTable
CREATE TABLE "OtpEvent" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "challengeId" UUID,
    "type" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OtpEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OtpEvent_userId_createdAt_idx" ON "OtpEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "OtpEvent_ipAddress_createdAt_idx" ON "OtpEvent"("ipAddress", "createdAt");

-- AddForeignKey
ALTER TABLE "OtpEvent" ADD CONSTRAINT "OtpEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
