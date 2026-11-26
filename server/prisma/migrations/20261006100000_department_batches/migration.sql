-- A department runs a batch independently of whether it has sections.
CREATE TABLE "department_batches" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "department_batches_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "department_batches_department_id_batch_id_key" ON "department_batches"("department_id", "batch_id");
CREATE INDEX "department_batches_college_id_idx" ON "department_batches"("college_id");
CREATE INDEX "department_batches_batch_id_idx" ON "department_batches"("batch_id");
ALTER TABLE "department_batches" ADD CONSTRAINT "department_batches_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "department_batches" ADD CONSTRAINT "department_batches_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "department_batches" ADD CONSTRAINT "department_batches_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: every department that has sections or students in a batch runs it.
INSERT INTO "department_batches" ("id", "college_id", "department_id", "batch_id")
SELECT 'db_' || md5(x.department_id || ':' || x.batch_id), x.college_id, x.department_id, x.batch_id
FROM (
  SELECT DISTINCT "college_id", "department_id", "batch_id" FROM "sections"
  UNION
  SELECT DISTINCT "college_id", "department_id", "batch_id" FROM "users" WHERE "college_id" IS NOT NULL AND "department_id" IS NOT NULL AND "batch_id" IS NOT NULL
) x
ON CONFLICT ("department_id", "batch_id") DO NOTHING;
