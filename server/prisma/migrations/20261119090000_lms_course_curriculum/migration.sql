-- A course that follows the college's curriculum: how it runs, its hierarchy levels and its teaching elements come
-- from LMS -> Settings -> Curriculum, and change with it rather than being set course by course.
ALTER TABLE "kalvi"."lms_courses" ADD COLUMN "follows_curriculum" BOOLEAN NOT NULL DEFAULT false;
