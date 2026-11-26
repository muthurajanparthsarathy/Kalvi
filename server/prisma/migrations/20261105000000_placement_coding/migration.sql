-- Placement · coding analytics: the reviewer's "coding usernames checked" tick, and one stats row per student per platform.

-- AlterTable
ALTER TABLE "placement_registrations" ADD COLUMN     "coding_reviewed_at" TIMESTAMP(3),
ADD COLUMN     "coding_reviewed_by_id" TEXT;

-- CreateTable
CREATE TABLE "placement_coding_stats" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "report" JSONB,
    "history" JSONB NOT NULL DEFAULT '[]',
    "error" TEXT,
    "fetched_at" TIMESTAMP(3),
    "attempted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "placement_coding_stats_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "placement_coding_stats_college_id_idx" ON "placement_coding_stats"("college_id");

-- CreateIndex
CREATE INDEX "placement_coding_stats_attempted_at_idx" ON "placement_coding_stats"("attempted_at");

-- CreateIndex
CREATE UNIQUE INDEX "placement_coding_stats_user_id_platform_key" ON "placement_coding_stats"("user_id", "platform");
