-- Task 0144: optional photographs of pupils, staff and guardians. One NEW table: no existing table or row changes, so the code before this migration runs on the schema after it.

-- CreateTable
CREATE TABLE "ProfilePhoto" (
    "id" TEXT NOT NULL,
    "studentId" TEXT,
    "staffId" TEXT,
    "guardianId" TEXT,
    "store" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "thumbKey" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProfilePhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProfilePhoto_studentId_key" ON "ProfilePhoto"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "ProfilePhoto_staffId_key" ON "ProfilePhoto"("staffId");

-- CreateIndex
CREATE UNIQUE INDEX "ProfilePhoto_guardianId_key" ON "ProfilePhoto"("guardianId");

-- CreateIndex
CREATE INDEX "ProfilePhoto_storageKey_idx" ON "ProfilePhoto"("storageKey");

-- AddForeignKey
ALTER TABLE "ProfilePhoto" ADD CONSTRAINT "ProfilePhoto_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfilePhoto" ADD CONSTRAINT "ProfilePhoto_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfilePhoto" ADD CONSTRAINT "ProfilePhoto_guardianId_fkey" FOREIGN KEY ("guardianId") REFERENCES "Guardian"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Exactly one person per picture.
ALTER TABLE "ProfilePhoto" ADD CONSTRAINT "ProfilePhoto_one_person" CHECK (num_nonnulls("studentId", "staffId", "guardianId") = 1);
ALTER TABLE "ProfilePhoto" ADD CONSTRAINT "ProfilePhoto_store" CHECK ("store" IN ('s3', 'r2', 'cloudinary', 'memory'));
ALTER TABLE "ProfilePhoto" ADD CONSTRAINT "ProfilePhoto_sane" CHECK ("bytes" > 0);
