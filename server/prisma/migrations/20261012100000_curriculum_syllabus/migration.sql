-- A course's syllabus read from the curriculum PDF (additive).
ALTER TABLE "curriculum_courses" ADD COLUMN "syllabus" JSONB;
