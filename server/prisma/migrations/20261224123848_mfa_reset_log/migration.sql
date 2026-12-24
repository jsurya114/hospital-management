-- CreateTable
CREATE TABLE "MfaReset" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "resetById" UUID,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MfaReset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MfaReset_userId_idx" ON "MfaReset"("userId");

-- AddForeignKey
ALTER TABLE "MfaReset" ADD CONSTRAINT "MfaReset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MfaReset" ADD CONSTRAINT "MfaReset_resetById_fkey" FOREIGN KEY ("resetById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
