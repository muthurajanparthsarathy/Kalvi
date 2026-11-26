-- Why an item ran differently from the plan, item by item: { "<outline node id>": "reason" }.
ALTER TABLE "kalvi"."lms_calendars" ADD COLUMN "actual_notes" JSONB;
