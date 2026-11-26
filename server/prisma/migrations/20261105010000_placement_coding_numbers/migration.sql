-- Placement · coding analytics: headline numbers on each stats row, so lists (drawer, drive candidates, reports)
-- can show coding columns without reading the full report JSON.

-- AlterTable
ALTER TABLE "placement_coding_stats" ADD COLUMN     "active_days" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "badges" INTEGER,
ADD COLUMN     "last_solved_at" TIMESTAMP(3),
ADD COLUMN     "rating" INTEGER,
ADD COLUMN     "rating_label" TEXT,
ADD COLUMN     "solved" INTEGER;
