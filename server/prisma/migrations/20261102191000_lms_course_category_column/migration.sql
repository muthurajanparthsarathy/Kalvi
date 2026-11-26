-- LMS: a course's field (Programming, Mathematics, Physics, English …), so every department's and kind of course can be told apart and filtered. (The empty 20261102190000 migration before this one was a slip — it changed nothing.)
-- AlterTable
ALTER TABLE "lms_courses" ADD COLUMN     "category" TEXT;

-- CreateIndex
CREATE INDEX "lms_courses_college_id_category_idx" ON "lms_courses"("college_id", "category");

