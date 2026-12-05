-- Task 0162: class categories. Additive only: two NEW tables, one new nullable column on ClassArm and one new unique index on SubjectOffering (id is already unique, so it cannot fail on
-- existing rows). No existing row changes, so the code before this migration runs on the schema after it, and the release that reads these goes out only after this has run.

-- AlterTable
ALTER TABLE "ClassArm" ADD COLUMN     "categoryId" TEXT;

-- CreateTable
CREATE TABLE "ClassCategory" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "arabicText" TEXT,
    "colour" TEXT NOT NULL DEFAULT 'brand',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "minSubjects" INTEGER,
    "maxSubjects" INTEGER,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClassCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubjectOfferingCategory" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "isOptional" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubjectOfferingCategory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClassCategory_branchId_idx" ON "ClassCategory"("branchId");

-- CreateIndex
CREATE UNIQUE INDEX "ClassCategory_branchId_id_key" ON "ClassCategory"("branchId", "id");

-- CreateIndex
CREATE INDEX "SubjectOfferingCategory_branchId_categoryId_idx" ON "SubjectOfferingCategory"("branchId", "categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "SubjectOfferingCategory_offeringId_categoryId_key" ON "SubjectOfferingCategory"("offeringId", "categoryId");

-- CreateIndex
CREATE INDEX "ClassArm_branchId_categoryId_idx" ON "ClassArm"("branchId", "categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "SubjectOffering_branchId_id_key" ON "SubjectOffering"("branchId", "id");

-- AddForeignKey
ALTER TABLE "ClassArm" ADD CONSTRAINT "ClassArm_branchId_categoryId_fkey" FOREIGN KEY ("branchId", "categoryId") REFERENCES "ClassCategory"("branchId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassCategory" ADD CONSTRAINT "ClassCategory_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectOfferingCategory" ADD CONSTRAINT "SubjectOfferingCategory_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectOfferingCategory" ADD CONSTRAINT "SubjectOfferingCategory_branchId_offeringId_fkey" FOREIGN KEY ("branchId", "offeringId") REFERENCES "SubjectOffering"("branchId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubjectOfferingCategory" ADD CONSTRAINT "SubjectOfferingCategory_branchId_categoryId_fkey" FOREIGN KEY ("branchId", "categoryId") REFERENCES "ClassCategory"("branchId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- What Prisma cannot express: one live category of a name per branch, ignoring case, and sensible limits.
CREATE UNIQUE INDEX "ClassCategory_live_name_key" ON "ClassCategory" ("branchId", lower("name")) WHERE "archivedAt" IS NULL;
ALTER TABLE "ClassCategory" ADD CONSTRAINT "ClassCategory_subject_limits" CHECK (
  ("minSubjects" IS NULL OR "minSubjects" BETWEEN 0 AND 30)
  AND ("maxSubjects" IS NULL OR "maxSubjects" BETWEEN 0 AND 30)
  AND ("minSubjects" IS NULL OR "maxSubjects" IS NULL OR "minSubjects" <= "maxSubjects")
);
