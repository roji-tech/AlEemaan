-- Task 0172: an invitation can preset the classes and subjects a teacher is given when they accept.
-- Additive and nullable: no existing row changes, and nothing reads the column but the new code.
ALTER TABLE "Invitation" ADD COLUMN "staff_info" JSONB;
