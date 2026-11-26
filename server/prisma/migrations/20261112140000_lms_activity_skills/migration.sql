-- AlterTable: the skills an assignment / assessment practises (course test configuration values).
ALTER TABLE "lms_activities" ADD COLUMN IF NOT EXISTS "skills" TEXT[] DEFAULT ARRAY[]::TEXT[];
