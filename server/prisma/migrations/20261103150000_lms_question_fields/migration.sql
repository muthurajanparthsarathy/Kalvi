-- AlterTable
ALTER TABLE "lms_questions" ADD COLUMN     "image_key" TEXT,
ADD COLUMN     "image_name" TEXT,
ADD COLUMN     "required" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "lms_submissions" ADD COLUMN     "files" JSONB;

