-- Family sign-in takes an access code unless the branch chooses otherwise (task 0197).
ALTER TABLE "Branch" ALTER COLUMN "legacyPortalSecrets" SET DEFAULT false;

-- A branch whose families cannot sign in yet has nobody relying on the old way, so it starts code only too. A branch already open to families keeps what it has.
UPDATE "Branch" SET "legacyPortalSecrets" = false WHERE "studentLoginEnabled" = false AND "parentLoginEnabled" = false;
