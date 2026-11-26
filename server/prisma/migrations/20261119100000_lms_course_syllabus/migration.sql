-- A course on the college's curriculum: the steps it was set up through, filled in — its category and L-T-P-C, its
-- objectives, its units and their periods, its outcomes, its books and its CO-PO mapping. Shaped by the curriculum's
-- steps (LMS -> Settings -> Curriculum), so a college that teaches a different way keeps a different shape here.
ALTER TABLE "kalvi"."lms_courses" ADD COLUMN "syllabus" JSONB;
