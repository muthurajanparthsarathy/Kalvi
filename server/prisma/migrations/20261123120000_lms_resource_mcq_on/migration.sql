-- A resource has MCQs only when its Upload / Edit form ticks MCQs (staff: + Add MCQ; students: the quiz).
ALTER TABLE "kalvi"."lms_resources" ADD COLUMN "mcq_on" BOOLEAN NOT NULL DEFAULT false;
