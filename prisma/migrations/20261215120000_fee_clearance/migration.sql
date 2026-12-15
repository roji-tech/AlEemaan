-- CreateTable
CREATE TABLE "FeeClearance" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "clearedByUserId" TEXT NOT NULL,
    "note" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeeClearance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FeeClearance_branchId_periodId_idx" ON "FeeClearance"("branchId", "periodId");

-- CreateIndex
CREATE UNIQUE INDEX "FeeClearance_branchId_id_key" ON "FeeClearance"("branchId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FeeClearance_studentId_periodId_key" ON "FeeClearance"("studentId", "periodId");

-- AddForeignKey
ALTER TABLE "FeeClearance" ADD CONSTRAINT "FeeClearance_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeClearance" ADD CONSTRAINT "FeeClearance_branchId_studentId_fkey" FOREIGN KEY ("branchId", "studentId") REFERENCES "StudentRecord"("branchId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeClearance" ADD CONSTRAINT "FeeClearance_branchId_periodId_fkey" FOREIGN KEY ("branchId", "periodId") REFERENCES "AcademicPeriod"("branchId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
