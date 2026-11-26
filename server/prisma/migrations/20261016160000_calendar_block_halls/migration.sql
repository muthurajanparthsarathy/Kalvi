-- Academic calendar: make blocking optional and per-hall (empty hall_ids + blocks = every hall) — additive.
ALTER TABLE "college_calendar_entries" ADD COLUMN "blocks" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "college_calendar_entries" ADD COLUMN "hall_ids" TEXT[] DEFAULT ARRAY[]::TEXT[];
