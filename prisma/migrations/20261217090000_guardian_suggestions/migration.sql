-- CreateEnum
CREATE TYPE "GuardianSuggestionStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "GuardianSuggestion" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "status" "GuardianSuggestionStatus" NOT NULL DEFAULT 'PENDING',
    "guardianId" TEXT,
    "name" VARCHAR(100),
    "phone" VARCHAR(40),
    "email" VARCHAR(254),
    "note" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionReason" VARCHAR(500),

    CONSTRAINT "GuardianSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuardianSuggestionPupil" (
    "id" TEXT NOT NULL,
    "suggestionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "relationship" "GuardianRelationship",
    "relationshipNote" VARCHAR(60),

    CONSTRAINT "GuardianSuggestionPupil_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GuardianSuggestion_branchId_status_createdAt_idx" ON "GuardianSuggestion"("branchId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "GuardianSuggestion_requestedById_status_idx" ON "GuardianSuggestion"("requestedById", "status");

-- CreateIndex
CREATE INDEX "GuardianSuggestion_guardianId_idx" ON "GuardianSuggestion"("guardianId");

-- CreateIndex
CREATE INDEX "GuardianSuggestionPupil_studentId_idx" ON "GuardianSuggestionPupil"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "GuardianSuggestionPupil_suggestionId_studentId_key" ON "GuardianSuggestionPupil"("suggestionId", "studentId");

-- AddForeignKey
ALTER TABLE "GuardianSuggestion" ADD CONSTRAINT "GuardianSuggestion_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuardianSuggestion" ADD CONSTRAINT "GuardianSuggestion_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuardianSuggestion" ADD CONSTRAINT "GuardianSuggestion_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuardianSuggestion" ADD CONSTRAINT "GuardianSuggestion_guardianId_fkey" FOREIGN KEY ("guardianId") REFERENCES "Guardian"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuardianSuggestionPupil" ADD CONSTRAINT "GuardianSuggestionPupil_suggestionId_fkey" FOREIGN KEY ("suggestionId") REFERENCES "GuardianSuggestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuardianSuggestionPupil" ADD CONSTRAINT "GuardianSuggestionPupil_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

