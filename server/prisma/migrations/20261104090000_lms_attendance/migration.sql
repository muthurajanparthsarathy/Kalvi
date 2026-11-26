-- AlterTable
ALTER TABLE "lms_enrolments" ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "status_at" TIMESTAMP(3),
ADD COLUMN     "status_note" TEXT;

-- CreateTable
CREATE TABLE "lms_attendance" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" TEXT NOT NULL,
    "half" TEXT,
    "reason" TEXT,
    "marked_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_attendance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lms_attendance_college_id_idx" ON "lms_attendance"("college_id");

-- CreateIndex
CREATE INDEX "lms_attendance_course_id_date_idx" ON "lms_attendance"("course_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "lms_attendance_course_id_user_id_date_key" ON "lms_attendance"("course_id", "user_id", "date");

-- AddForeignKey
ALTER TABLE "lms_attendance" ADD CONSTRAINT "lms_attendance_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_attendance" ADD CONSTRAINT "lms_attendance_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

