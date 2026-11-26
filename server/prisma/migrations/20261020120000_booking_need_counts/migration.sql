-- A booking says how many of each equipment it needs (e.g. 2 mics) — additive.
ALTER TABLE "hall_bookings" ADD COLUMN "need_counts" JSONB NOT NULL DEFAULT '{}';
