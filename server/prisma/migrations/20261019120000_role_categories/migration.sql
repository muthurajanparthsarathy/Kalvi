-- A role name / role can belong to several modules (categories).
ALTER TABLE "field_options" ADD COLUMN "categories" TEXT[] DEFAULT ARRAY[]::TEXT[];
UPDATE "field_options" SET "categories" = ARRAY["category"] WHERE "category" IS NOT NULL;
ALTER TABLE "field_options" DROP COLUMN "category";

ALTER TABLE "roles" ADD COLUMN "categories" TEXT[] DEFAULT ARRAY[]::TEXT[];
-- Custom roles that got a category (not from a module template) keep it as a category, not as an activation module.
UPDATE "roles" SET "categories" = ARRAY["module_key"], "module_key" = NULL WHERE "is_system" = false AND "template_key" IS NULL AND "module_key" IS NOT NULL;
