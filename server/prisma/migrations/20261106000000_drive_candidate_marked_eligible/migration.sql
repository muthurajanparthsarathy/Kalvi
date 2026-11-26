-- Placement · drives: a nearly eligible student the cell marked as eligible by hand.

-- AlterTable
ALTER TABLE "placement_drive_candidates" ADD COLUMN     "marked_eligible_at" TIMESTAMP(3),
ADD COLUMN     "marked_eligible_by" TEXT;
