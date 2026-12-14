-- Task 0186 D1: an access code lasts one term. A code records the term it was made for; codes already printed are bound to today's current term, so they keep working until the next one.
ALTER TABLE "Guardian" ADD COLUMN "codePeriodIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "StudentRecord" ADD COLUMN "pupilCodePeriodId" TEXT;

UPDATE "Guardian" g SET "codePeriodIds" = ARRAY(
  SELECT DISTINCT p."id" FROM "StudentGuardian" sg
  JOIN "AcademicPeriod" p ON p."branchId" = sg."branchId" AND p."isCurrent" AND p."archivedAt" IS NULL
  WHERE sg."guardianId" = g."id"
) WHERE g."codeHash" IS NOT NULL;

UPDATE "StudentRecord" s SET "pupilCodePeriodId" = (
  SELECT p."id" FROM "AcademicPeriod" p
  WHERE p."branchId" = s."branchId" AND p."isCurrent" AND p."archivedAt" IS NULL
  ORDER BY p."startDate" DESC LIMIT 1
) WHERE s."pupilCodeHash" IS NOT NULL;
