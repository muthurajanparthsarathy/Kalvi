-- Sections now belong to a semester within a batch.
ALTER TABLE "sections" ADD COLUMN "semester" INTEGER NOT NULL DEFAULT 1;

-- Backfill: existing sections run in their batch's current semester
-- (academic year starts in June; odd term Jun–Nov, even term Dec–May).
UPDATE "sections" s
SET "semester" = GREATEST(1, LEAST(d."duration_years" * 2,
  ((CASE WHEN EXTRACT(MONTH FROM now()) >= 6 THEN EXTRACT(YEAR FROM now()) ELSE EXTRACT(YEAR FROM now()) - 1 END)::int - b."admission_year") * 2
  + (CASE WHEN EXTRACT(MONTH FROM now()) BETWEEN 6 AND 11 THEN 1 ELSE 2 END)))
FROM "batches" b JOIN "degrees" d ON d."id" = b."degree_id"
WHERE b."id" = s."batch_id";

DROP INDEX IF EXISTS "sections_department_id_batch_id_name_key";
DROP INDEX IF EXISTS "sections_department_id_batch_id_idx";
CREATE UNIQUE INDEX "sections_department_id_batch_id_semester_name_key" ON "sections"("department_id", "batch_id", "semester", "name");
CREATE INDEX "sections_department_id_batch_id_semester_idx" ON "sections"("department_id", "batch_id", "semester");
