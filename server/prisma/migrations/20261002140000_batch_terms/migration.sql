-- Semester start/end dates per batch.
CREATE TABLE "batch_terms" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "semester" INTEGER NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "batch_terms_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "batch_terms_batch_id_semester_key" ON "batch_terms"("batch_id", "semester");
CREATE INDEX "batch_terms_college_id_idx" ON "batch_terms"("college_id");
ALTER TABLE "batch_terms" ADD CONSTRAINT "batch_terms_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "batch_terms" ADD CONSTRAINT "batch_terms_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
