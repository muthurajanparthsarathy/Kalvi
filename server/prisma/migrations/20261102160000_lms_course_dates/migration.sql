-- LMS: when a course runs — its start and end dates (the academic year is no longer asked).
-- AlterTable
ALTER TABLE "lms_courses" ADD COLUMN     "ends_on" DATE,
ADD COLUMN     "starts_on" DATE;

