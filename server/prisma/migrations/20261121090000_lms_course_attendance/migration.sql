-- Whether a course takes daily attendance — asked when the course is added (or in its details). Off for a new course
-- unless ticked; courses that already have attendance marked keep it on, so nothing they recorded drops out of sight.
ALTER TABLE "kalvi"."lms_courses" ADD COLUMN "takes_attendance" BOOLEAN NOT NULL DEFAULT false;
UPDATE "kalvi"."lms_courses" c SET "takes_attendance" = true WHERE EXISTS (SELECT 1 FROM "kalvi"."lms_attendance" a WHERE a."course_id" = c."id");
