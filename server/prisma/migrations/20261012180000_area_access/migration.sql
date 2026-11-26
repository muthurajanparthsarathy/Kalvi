-- Who manages (or may only view) one area of the academic structure: a degree, a department, a department's batch or a section.
CREATE TABLE "area_access" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "degree_id" TEXT NOT NULL,
    "department_id" TEXT,
    "batch_id" TEXT,
    "section_id" TEXT,
    "access" TEXT NOT NULL DEFAULT 'MANAGE',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "area_access_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "area_access_college_id_idx" ON "area_access"("college_id");
CREATE INDEX "area_access_user_id_idx" ON "area_access"("user_id");
ALTER TABLE "area_access" ADD CONSTRAINT "area_access_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "area_access" ADD CONSTRAINT "area_access_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "area_access" ADD CONSTRAINT "area_access_degree_id_fkey" FOREIGN KEY ("degree_id") REFERENCES "degrees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "area_access" ADD CONSTRAINT "area_access_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "area_access" ADD CONSTRAINT "area_access_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "area_access" ADD CONSTRAINT "area_access_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
