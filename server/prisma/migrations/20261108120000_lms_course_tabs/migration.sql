-- AlterTable
ALTER TABLE "lms_courses" ADD COLUMN     "tabs" TEXT[] DEFAULT ARRAY[]::TEXT[];

