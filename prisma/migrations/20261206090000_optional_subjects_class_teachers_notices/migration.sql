-- Tasks 0148, 0152 and 0153: optional subjects, several class teachers and notifications to staff. Additive only: one column with a default, four NEW tables and one new
-- unique index on StudentEnrollment (id is already unique, so it cannot fail on existing rows). No existing row changes, so the code before this migration runs on the schema
-- after it, and the release that reads these goes out only after this has run.

-- AlterTable
ALTER TABLE "SubjectOffering" ADD COLUMN     "isOptional" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "EnrollmentOptionalSubject" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "byUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EnrollmentOptionalSubject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportNotOffered" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "classArmId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportNotOffered_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClassArmCoTeacher" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "classArmId" TEXT NOT NULL,
    "staffRecordId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClassArmCoTeacher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffNotification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "studentId" TEXT,
    "detail" JSONB NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffNotification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EnrollmentOptionalSubject_branchId_subjectId_idx" ON "EnrollmentOptionalSubject"("branchId", "subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "EnrollmentOptionalSubject_enrollmentId_subjectId_key" ON "EnrollmentOptionalSubject"("enrollmentId", "subjectId");

-- CreateIndex
CREATE INDEX "ReportNotOffered_branchId_periodId_classArmId_subjectId_idx" ON "ReportNotOffered"("branchId", "periodId", "classArmId", "subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "ReportNotOffered_studentId_periodId_subjectId_key" ON "ReportNotOffered"("studentId", "periodId", "subjectId");

-- CreateIndex
CREATE INDEX "ClassArmCoTeacher_branchId_staffRecordId_idx" ON "ClassArmCoTeacher"("branchId", "staffRecordId");

-- CreateIndex
CREATE UNIQUE INDEX "ClassArmCoTeacher_classArmId_staffRecordId_key" ON "ClassArmCoTeacher"("classArmId", "staffRecordId");

-- CreateIndex
CREATE INDEX "StaffNotification_userId_readAt_createdAt_idx" ON "StaffNotification"("userId", "readAt", "createdAt");

-- CreateIndex
CREATE INDEX "StaffNotification_branchId_actorUserId_createdAt_idx" ON "StaffNotification"("branchId", "actorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "StaffNotification_studentId_idx" ON "StaffNotification"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "StudentEnrollment_branchId_id_key" ON "StudentEnrollment"("branchId", "id");

-- AddForeignKey
ALTER TABLE "EnrollmentOptionalSubject" ADD CONSTRAINT "EnrollmentOptionalSubject_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnrollmentOptionalSubject" ADD CONSTRAINT "EnrollmentOptionalSubject_branchId_enrollmentId_fkey" FOREIGN KEY ("branchId", "enrollmentId") REFERENCES "StudentEnrollment"("branchId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnrollmentOptionalSubject" ADD CONSTRAINT "EnrollmentOptionalSubject_branchId_subjectId_fkey" FOREIGN KEY ("branchId", "subjectId") REFERENCES "Subject"("branchId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportNotOffered" ADD CONSTRAINT "ReportNotOffered_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportNotOffered" ADD CONSTRAINT "ReportNotOffered_branchId_studentId_fkey" FOREIGN KEY ("branchId", "studentId") REFERENCES "StudentRecord"("branchId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportNotOffered" ADD CONSTRAINT "ReportNotOffered_branchId_periodId_fkey" FOREIGN KEY ("branchId", "periodId") REFERENCES "AcademicPeriod"("branchId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportNotOffered" ADD CONSTRAINT "ReportNotOffered_branchId_subjectId_fkey" FOREIGN KEY ("branchId", "subjectId") REFERENCES "Subject"("branchId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportNotOffered" ADD CONSTRAINT "ReportNotOffered_branchId_classArmId_fkey" FOREIGN KEY ("branchId", "classArmId") REFERENCES "ClassArm"("branchId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassArmCoTeacher" ADD CONSTRAINT "ClassArmCoTeacher_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassArmCoTeacher" ADD CONSTRAINT "ClassArmCoTeacher_branchId_classArmId_fkey" FOREIGN KEY ("branchId", "classArmId") REFERENCES "ClassArm"("branchId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassArmCoTeacher" ADD CONSTRAINT "ClassArmCoTeacher_branchId_staffRecordId_fkey" FOREIGN KEY ("branchId", "staffRecordId") REFERENCES "StaffRecord"("branchId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffNotification" ADD CONSTRAINT "StaffNotification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffNotification" ADD CONSTRAINT "StaffNotification_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffNotification" ADD CONSTRAINT "StaffNotification_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

