-- A company can have several contact persons (one marked primary). The contact_name / primary_* / secondary_*
-- columns keep mirroring the primary contact for lists and search.
ALTER TABLE "placement_companies" ADD COLUMN "contacts" JSONB NOT NULL DEFAULT '[]';

UPDATE "placement_companies"
SET "contacts" = jsonb_build_array(jsonb_build_object(
  'uid', substr(md5("id" || ':contact'), 1, 10),
  'name', "contact_name",
  'designation', '',
  'primaryEmail', coalesce("primary_email", ''),
  'primaryPhone', coalesce("primary_phone", ''),
  'secondaryEmail', coalesce("secondary_email", ''),
  'secondaryPhone', coalesce("secondary_phone", ''),
  'isPrimary', true
))
WHERE "contact_name" IS NOT NULL AND "contact_name" <> '';
