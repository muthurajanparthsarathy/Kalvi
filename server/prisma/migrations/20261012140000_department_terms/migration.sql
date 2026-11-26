-- A semester's own dates for some departments of a batch.
CREATE TABLE "department_terms" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "semester" INTEGER NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "department_terms_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "department_terms_batch_id_department_id_semester_key" ON "department_terms"("batch_id", "department_id", "semester");
CREATE INDEX "department_terms_college_id_idx" ON "department_terms"("college_id");
ALTER TABLE "department_terms" ADD CONSTRAINT "department_terms_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "department_terms" ADD CONSTRAINT "department_terms_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "department_terms" ADD CONSTRAINT "department_terms_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
