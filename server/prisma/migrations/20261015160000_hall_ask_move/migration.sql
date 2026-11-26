-- Hall booking: ask someone to move their booking (emergencies), and moving a booking to another date / time.
ALTER TABLE "hall_bookings" ADD COLUMN "asked_booking_id" TEXT,
ADD COLUMN "ask_reason" TEXT,
ADD COLUMN "ask_reply" TEXT,
ADD COLUMN "ask_replied_at" TIMESTAMP(3),
ADD COLUMN "ask_outcome" TEXT,
ADD COLUMN "moved_at" TIMESTAMP(3),
ADD COLUMN "moved_from_date" DATE,
ADD COLUMN "moved_from_starts_at" TEXT,
ADD COLUMN "moved_from_ends_at" TEXT,
ADD COLUMN "move_note" TEXT;

CREATE INDEX "hall_bookings_asked_booking_id_idx" ON "hall_bookings"("asked_booking_id");

ALTER TABLE "hall_bookings" ADD CONSTRAINT "hall_bookings_asked_booking_id_fkey" FOREIGN KEY ("asked_booking_id") REFERENCES "hall_bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;
