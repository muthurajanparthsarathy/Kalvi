-- LMS: program (code) questions keep their language, starter code and test cases; hand-ins keep the tests passed.
-- AlterTable
ALTER TABLE "lms_questions" ADD COLUMN     "config" JSONB;

-- AlterTable
ALTER TABLE "lms_submissions" ADD COLUMN     "results" JSONB;

