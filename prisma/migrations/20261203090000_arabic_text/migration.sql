-- Task 0138: the Arabic form of a name, beside the English one. Nullable columns only: no existing row changes and nothing is read differently until one is filled in.

ALTER TABLE "AcademicSession" ADD COLUMN "arabicText" TEXT;

ALTER TABLE "ClassArm" ADD COLUMN "arabicText" TEXT;

ALTER TABLE "ClassGroup" ADD COLUMN "arabicText" TEXT;

ALTER TABLE "StaffRecord" ADD COLUMN "arabicText" TEXT;

ALTER TABLE "StudentRecord" ADD COLUMN "arabicText" TEXT;

ALTER TABLE "Subject" ADD COLUMN "arabicText" TEXT;

ALTER TABLE "SubjectCatalog" ADD COLUMN "arabicText" TEXT;
