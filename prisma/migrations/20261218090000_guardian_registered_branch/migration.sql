-- AlterTable
ALTER TABLE "Guardian" ADD COLUMN     "registeredBranchId" TEXT;

-- CreateIndex
CREATE INDEX "Guardian_registeredBranchId_idx" ON "Guardian"("registeredBranchId");

-- AddForeignKey
ALTER TABLE "Guardian" ADD CONSTRAINT "Guardian_registeredBranchId_fkey" FOREIGN KEY ("registeredBranchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

