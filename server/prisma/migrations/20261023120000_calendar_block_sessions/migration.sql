-- A calendar entry can block only some sessions of its days ("09:00-10:00" …); empty = the whole day — additive.
ALTER TABLE "college_calendar_entries" ADD COLUMN "slots" TEXT[] NOT NULL DEFAULT '{}';
