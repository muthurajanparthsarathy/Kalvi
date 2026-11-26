-- AlterTable
ALTER TABLE "colleges" ADD COLUMN     "affiliation" TEXT,
ADD COLUMN     "draft" JSONB;

-- CreateTable
CREATE TABLE "provisioning_runs" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "step" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "error" TEXT,
    "actor_id" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "provisioning_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "provisioning_runs_college_id_started_at_idx" ON "provisioning_runs"("college_id", "started_at");

-- AddForeignKey
ALTER TABLE "provisioning_runs" ADD CONSTRAINT "provisioning_runs_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

