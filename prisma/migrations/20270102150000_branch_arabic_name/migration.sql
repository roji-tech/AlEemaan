-- A branch's Arabic name, and whether Arabic names lead in it (task 0201; NULL follows the school). Additive: old code does not read either column.
ALTER TABLE "Branch" ADD COLUMN "arabicText" TEXT,
ADD COLUMN "arabicLeads" BOOLEAN;
