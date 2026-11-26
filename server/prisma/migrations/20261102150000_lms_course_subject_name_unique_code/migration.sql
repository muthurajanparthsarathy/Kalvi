-- LMS: a course keeps its subject as typed, and its code is unique in the college.
-- DropIndex
DROP INDEX "lms_courses_college_id_code_idx";

-- AlterTable
ALTER TABLE "lms_courses" ADD COLUMN     "subject_name" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "lms_courses_college_id_code_key" ON "lms_courses"("college_id", "code");

