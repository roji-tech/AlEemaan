-- A class's own school days (task 0200): day numbers 1 (Monday) to 7 (Sunday). Empty means the class follows its branch.
ALTER TABLE "ClassGroup" ADD COLUMN "schoolDays" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
