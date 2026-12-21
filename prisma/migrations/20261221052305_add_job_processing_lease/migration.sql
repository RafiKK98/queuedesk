-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "leaseExpiresAt" TIMESTAMP(3),
ADD COLUMN     "processingOwner" TEXT;

-- CreateIndex
CREATE INDEX "Job_status_leaseExpiresAt_idx" ON "Job"("status", "leaseExpiresAt");
