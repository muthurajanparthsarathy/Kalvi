-- Role names get a category (a module key: lms, placement, hall, events …) — additive.
ALTER TABLE "field_options" ADD COLUMN "category" TEXT;

-- Starter role names that belong to a module.
UPDATE "field_options" SET "category" = 'placement' WHERE "kind" = 'role_name' AND "label" IN ('Placement Officer', 'Placement Coordinator', 'Department Placement Coordinator', 'Training Coordinator');
UPDATE "field_options" SET "category" = 'hall' WHERE "kind" = 'role_name' AND "label" IN ('Hall Manager', 'Hall support staff');
UPDATE "field_options" SET "category" = 'events' WHERE "kind" = 'role_name' AND "label" = 'Event Coordinator';
UPDATE "field_options" SET "category" = 'hostel' WHERE "kind" = 'role_name' AND "label" = 'Hostel Warden';

-- Names of roles that already belong to a module take that module.
UPDATE "field_options" f SET "category" = r."module_key"
FROM "roles" r
WHERE f."kind" = 'role_name' AND f."category" IS NULL AND r."college_id" = f."college_id" AND lower(r."name") = lower(f."label") AND r."module_key" IS NOT NULL;
