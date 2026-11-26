-- Registration window: students start / edit / upload their placement registration only while staff keep it open.
ALTER TABLE "placement_participation"
  ADD COLUMN "reg_opens_at" TIMESTAMP(3),
  ADD COLUMN "reg_closes_at" TIMESTAMP(3),
  ADD COLUMN "reg_window_by_id" TEXT,
  ADD COLUMN "reg_window_by_name" TEXT,
  ADD COLUMN "reg_window_set_at" TIMESTAMP(3);

CREATE INDEX "placement_participation_college_id_reg_closes_at_idx" ON "placement_participation"("college_id", "reg_closes_at");
