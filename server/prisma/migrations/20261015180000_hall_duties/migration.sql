-- Hall booking: each team job's task per booking (ready before, done after), and the ready / not-ready notices.
-- AlterTable
ALTER TABLE "hall_bookings" ADD COLUMN     "escalated_at" TIMESTAMP(3),
ADD COLUMN     "ready_notified_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "hall_duties" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "booking_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "ready_at" TIMESTAMP(3),
    "ready_by_id" TEXT,
    "done_at" TIMESTAMP(3),
    "done_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hall_duties_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "hall_duties_college_id_idx" ON "hall_duties"("college_id");

-- CreateIndex
CREATE UNIQUE INDEX "hall_duties_booking_id_role_key" ON "hall_duties"("booking_id", "role");

-- AddForeignKey
ALTER TABLE "hall_duties" ADD CONSTRAINT "hall_duties_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "hall_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hall_duties" ADD CONSTRAINT "hall_duties_ready_by_id_fkey" FOREIGN KEY ("ready_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hall_duties" ADD CONSTRAINT "hall_duties_done_by_id_fkey" FOREIGN KEY ("done_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

