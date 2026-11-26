-- LMS: an activity is an assignment or an assessment; what it holds is a quiz, a program, or both (combined).
-- AlterTable
ALTER TABLE "lms_activities" ADD COLUMN     "content" TEXT NOT NULL DEFAULT 'QUIZ';


-- Activities made as the short-lived PROGRAM kind become program-only assignments.
UPDATE "lms_activities" SET "kind" = 'ASSIGNMENT', "content" = 'PROGRAM' WHERE "kind" = 'PROGRAM';
-- Anything already holding program questions next to quiz ones is combined.
UPDATE "lms_activities" a SET "content" = 'COMBINED'
WHERE EXISTS (SELECT 1 FROM "lms_questions" q WHERE q."activity_id" = a."id" AND q."type" = 'CODE')
  AND EXISTS (SELECT 1 FROM "lms_questions" q WHERE q."activity_id" = a."id" AND q."type" <> 'CODE');
-- … and anything holding only program questions is a program.
UPDATE "lms_activities" a SET "content" = 'PROGRAM'
WHERE EXISTS (SELECT 1 FROM "lms_questions" q WHERE q."activity_id" = a."id" AND q."type" = 'CODE')
  AND NOT EXISTS (SELECT 1 FROM "lms_questions" q WHERE q."activity_id" = a."id" AND q."type" <> 'CODE');
