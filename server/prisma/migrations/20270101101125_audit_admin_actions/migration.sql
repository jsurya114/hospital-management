-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "detail" TEXT,
ADD COLUMN     "targetUserId" UUID;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
