-- Teaching time lost to no class at all (leave, a function, a strike), item by item: { "<node id>": hours }.
-- Unlike a shorter item, lost time still passes: the item and everything after it move later by that much.
ALTER TABLE "kalvi"."lms_calendars" ADD COLUMN "actual_lost" JSONB;
