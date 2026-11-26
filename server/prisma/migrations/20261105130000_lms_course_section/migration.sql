-- AlterTable
ALTER TABLE "lms_courses" ADD COLUMN     "section_id" TEXT;

-- CreateIndex
CREATE INDEX "lms_courses_section_id_idx" ON "lms_courses"("section_id");

-- AddForeignKey
ALTER TABLE "lms_courses" ADD CONSTRAINT "lms_courses_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

