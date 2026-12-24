/*
  Warnings:

  - You are about to drop the column `previousRefreshTokenHash` on the `Session` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "Session_previousRefreshTokenHash_idx";

-- AlterTable
ALTER TABLE "Session" DROP COLUMN "previousRefreshTokenHash";

-- CreateTable
CREATE TABLE "RefreshTokenHistory" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "rotatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshTokenHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RefreshTokenHistory_tokenHash_key" ON "RefreshTokenHistory"("tokenHash");

-- CreateIndex
CREATE INDEX "RefreshTokenHistory_sessionId_idx" ON "RefreshTokenHistory"("sessionId");

-- AddForeignKey
ALTER TABLE "RefreshTokenHistory" ADD CONSTRAINT "RefreshTokenHistory_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
