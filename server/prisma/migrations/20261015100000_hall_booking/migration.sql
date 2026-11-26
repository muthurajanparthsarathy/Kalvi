-- Hall booking: halls, their support team, the college's slots, closed days and bookings.
CREATE TABLE "halls" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "building" TEXT,
    "floor" TEXT,
    "capacity" INTEGER NOT NULL,
    "facilities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "photo_key" TEXT,
    "description" TEXT,
    "department_id" TEXT,
    "bookable_by" TEXT NOT NULL DEFAULT 'ALL',
    "approval" TEXT NOT NULL,
    "instant_max_slots" INTEGER,
    "instant_own_department" BOOLEAN NOT NULL DEFAULT false,
    "advance_days" INTEGER NOT NULL DEFAULT 60,
    "max_slots" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "halls_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "halls_college_id_idx" ON "halls"("college_id");
ALTER TABLE "halls" ADD CONSTRAINT "halls_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "halls" ADD CONSTRAINT "halls_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "hall_team" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "hall_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "label" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hall_team_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hall_team_hall_id_user_id_role_key" ON "hall_team"("hall_id", "user_id", "role");
CREATE INDEX "hall_team_college_id_user_id_idx" ON "hall_team"("college_id", "user_id");
ALTER TABLE "hall_team" ADD CONSTRAINT "hall_team_hall_id_fkey" FOREIGN KEY ("hall_id") REFERENCES "halls"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hall_team" ADD CONSTRAINT "hall_team_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "hall_slots" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "starts_at" TEXT NOT NULL,
    "ends_at" TEXT NOT NULL,
    "label" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "hall_slots_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "hall_slots_college_id_idx" ON "hall_slots"("college_id");
ALTER TABLE "hall_slots" ADD CONSTRAINT "hall_slots_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "hall_closures" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "hall_id" TEXT,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hall_closures_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "hall_closures_college_id_idx" ON "hall_closures"("college_id");
ALTER TABLE "hall_closures" ADD CONSTRAINT "hall_closures_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hall_closures" ADD CONSTRAINT "hall_closures_hall_id_fkey" FOREIGN KEY ("hall_id") REFERENCES "halls"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "hall_bookings" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "hall_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "starts_at" TEXT NOT NULL,
    "ends_at" TEXT NOT NULL,
    "slot_count" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "purpose" TEXT,
    "attendees" INTEGER NOT NULL,
    "needs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT,
    "contact_name" TEXT,
    "contact_phone" TEXT,
    "booked_by_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "instant" BOOLEAN NOT NULL DEFAULT false,
    "decided_by_id" TEXT,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "cancelled_by_id" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "cancel_note" TEXT,
    "reminded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "hall_bookings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hall_bookings_college_id_code_key" ON "hall_bookings"("college_id", "code");
CREATE INDEX "hall_bookings_college_id_hall_id_date_idx" ON "hall_bookings"("college_id", "hall_id", "date");
CREATE INDEX "hall_bookings_booked_by_id_idx" ON "hall_bookings"("booked_by_id");
ALTER TABLE "hall_bookings" ADD CONSTRAINT "hall_bookings_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hall_bookings" ADD CONSTRAINT "hall_bookings_hall_id_fkey" FOREIGN KEY ("hall_id") REFERENCES "halls"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hall_bookings" ADD CONSTRAINT "hall_bookings_booked_by_id_fkey" FOREIGN KEY ("booked_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hall_bookings" ADD CONSTRAINT "hall_bookings_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
