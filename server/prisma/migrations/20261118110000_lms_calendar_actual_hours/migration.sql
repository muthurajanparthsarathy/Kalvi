-- A course's actual hours, item by item: what a topic's element really took when it differed from the plan.
-- { "<outline node id>": { "<teaching element>": hours } } — an item or element left out ran as planned.
ALTER TABLE "kalvi"."lms_calendars" ADD COLUMN "actual_hours" JSONB;
