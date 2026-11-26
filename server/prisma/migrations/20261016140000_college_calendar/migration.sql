-- Academic calendar: holidays, vacations and events (holidays & vacations block hall bookings) — additive, new table.
CREATE TABLE "college_calendar_entries" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "note" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "college_calendar_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "college_calendar_entries_college_id_from_date_idx" ON "college_calendar_entries"("college_id", "from_date");

-- AddForeignKey
ALTER TABLE "college_calendar_entries" ADD CONSTRAINT "college_calendar_entries_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;
