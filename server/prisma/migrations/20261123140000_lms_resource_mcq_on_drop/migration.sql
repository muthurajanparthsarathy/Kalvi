-- MCQs are switched on per tab in the course's details now (resourceTypes.mcq), not per file: the per-file switch goes.
ALTER TABLE "kalvi"."lms_resources" DROP COLUMN "mcq_on";
