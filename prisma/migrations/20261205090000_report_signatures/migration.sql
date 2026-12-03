-- Task 0146: signature and stamp images for report cards. One NEW table: no existing table or row changes, so the code before this migration runs on the schema after it.

-- CreateTable
CREATE TABLE "ReportSignature" (
    "id" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "staffId" TEXT,
    "store" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportSignature_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReportSignature_slot_key" ON "ReportSignature"("slot");

-- CreateIndex
CREATE UNIQUE INDEX "ReportSignature_staffId_key" ON "ReportSignature"("staffId");

-- CreateIndex
CREATE INDEX "ReportSignature_branchId_idx" ON "ReportSignature"("branchId");

-- AddForeignKey
ALTER TABLE "ReportSignature" ADD CONSTRAINT "ReportSignature_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportSignature" ADD CONSTRAINT "ReportSignature_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A teacher's signature belongs to a staff record; the school's two do not.
ALTER TABLE "ReportSignature" ADD CONSTRAINT "ReportSignature_kind" CHECK ("kind" IN ('PRINCIPAL', 'STAMP', 'TEACHER') AND (("kind" = 'TEACHER') = ("staffId" IS NOT NULL)));
ALTER TABLE "ReportSignature" ADD CONSTRAINT "ReportSignature_store" CHECK ("store" IN ('s3', 'r2', 'cloudinary', 'memory'));
ALTER TABLE "ReportSignature" ADD CONSTRAINT "ReportSignature_sane" CHECK ("bytes" > 0 AND "width" > 0 AND "height" > 0);
