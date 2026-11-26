-- AlterTable
ALTER TABLE "lms_activities" ADD COLUMN     "code" TEXT,
ADD COLUMN     "cut_off_at" TIMESTAMP(3),
ADD COLUMN     "description" TEXT,
ADD COLUMN     "grade_by" TIMESTAMP(3),
ADD COLUMN     "graded" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "grading" JSONB,
ADD COLUMN     "level" TEXT,
ADD COLUMN     "notify" JSONB,
ADD COLUMN     "plan" JSONB,
ADD COLUMN     "program_marks" DOUBLE PRECISION,
ADD COLUMN     "quiz_marks" DOUBLE PRECISION,
ADD COLUMN     "test_type" TEXT,
ADD COLUMN     "total_marks" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "lms_questions" ADD COLUMN     "difficulty" TEXT;


-- Exercises already there get their codes: EX101, EX102 … in each course, oldest first.
UPDATE "lms_activities" AS a
SET "code" = 'EX' || (r.n + 100)::text
FROM (SELECT "id", ROW_NUMBER() OVER (PARTITION BY "course_id" ORDER BY "created_at", "id") AS n FROM "lms_activities") AS r
WHERE a."id" = r."id" AND a."code" IS NULL;
