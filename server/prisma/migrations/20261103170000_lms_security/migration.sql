-- AlterTable
ALTER TABLE "lms_activities" ADD COLUMN     "security" JSONB;

-- AlterTable
ALTER TABLE "lms_submissions" ADD COLUMN     "proctor" JSONB;

