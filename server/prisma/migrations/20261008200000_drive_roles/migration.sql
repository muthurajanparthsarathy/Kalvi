-- A drive can hire for several job roles; `role` keeps a comma-joined copy for lists, emails and reports.
ALTER TABLE "placement_drives" ADD COLUMN "roles" TEXT[] DEFAULT ARRAY[]::TEXT[];
UPDATE "placement_drives" SET "roles" = ARRAY["role"] WHERE "role" IS NOT NULL AND "role" <> '';
