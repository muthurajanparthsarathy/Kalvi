-- CreateTable
CREATE TABLE "lms_calendars" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "start_date" DATE,
    "sessions" JSONB,
    "working_days" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5, 6]::INTEGER[],
    "deviations" JSONB,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_calendars_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lms_calendars_course_id_key" ON "lms_calendars"("course_id");

-- CreateIndex
CREATE INDEX "lms_calendars_college_id_idx" ON "lms_calendars"("college_id");

-- AddForeignKey
ALTER TABLE "lms_calendars" ADD CONSTRAINT "lms_calendars_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

