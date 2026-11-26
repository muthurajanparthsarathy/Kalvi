-- DPC / PC reviewers: who verifies and who confirms placement registrations, for which classes (additive only).
CREATE TABLE "placement_reviewers" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "scopes" JSONB NOT NULL DEFAULT '[]',
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "placement_reviewers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "placement_reviewers_college_id_user_id_stage_key" ON "placement_reviewers"("college_id", "user_id", "stage");
CREATE INDEX "placement_reviewers_college_id_idx" ON "placement_reviewers"("college_id");
ALTER TABLE "placement_reviewers" ADD CONSTRAINT "placement_reviewers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Who did DPC.Verification (PC.Confirmation must be a different person).
ALTER TABLE "placement_registrations" ADD COLUMN "verified_at" TIMESTAMP(3);
ALTER TABLE "placement_registrations" ADD COLUMN "verified_by_id" TEXT;
