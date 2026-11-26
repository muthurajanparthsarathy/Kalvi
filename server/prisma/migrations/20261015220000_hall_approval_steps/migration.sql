-- Hall booking: approval in steps (who approves, in order) — additive.
CREATE TABLE "hall_approval_steps" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "hall_id" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "user_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hall_approval_steps_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "hall_approval_steps_hall_id_level_key" ON "hall_approval_steps"("hall_id", "level");
CREATE INDEX "hall_approval_steps_college_id_idx" ON "hall_approval_steps"("college_id");

ALTER TABLE "hall_approval_steps" ADD CONSTRAINT "hall_approval_steps_hall_id_fkey" FOREIGN KEY ("hall_id") REFERENCES "halls"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "hall_bookings" ADD COLUMN "approval_plan" JSONB,
ADD COLUMN "approval_step" INTEGER,
ADD COLUMN "approver_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "decider_ids" TEXT[] DEFAULT ARRAY[]::TEXT[];
