-- Placement Hub: 4-step registration with per-document review, drive criteria/rounds, drive candidates.

-- Alternate email collected when a student says they're interested.
ALTER TABLE "users" ADD COLUMN "alternate_email" TEXT;

-- Registration: the full 4-step profile + review state.
ALTER TABLE "placement_registrations"
  ADD COLUMN "profile" JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN "step" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "review_status" TEXT NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "details_reviewed_at" TIMESTAMP(3),
  ADD COLUMN "details_reviewed_by_id" TEXT,
  ADD COLUMN "review_note" TEXT,
  ADD COLUMN "approved_at" TIMESTAMP(3),
  ADD COLUMN "approved_by_id" TEXT;

-- Existing submitted registrations keep their place in the review flow.
UPDATE "placement_registrations" r SET "review_status" = CASE p."status"
    WHEN 'APPROVED' THEN 'APPROVED'
    WHEN 'VERIFIED' THEN 'VERIFIED'
    WHEN 'REGISTERED' THEN 'PENDING_VERIFICATION'
    ELSE 'DRAFT' END
  FROM "placement_participation" p WHERE p."id" = r."participation_id";

-- One row per uploaded file; replaced files are kept (superseded_at) for review history.
CREATE TABLE "placement_documents" (
  "id" TEXT NOT NULL,
  "college_id" TEXT NOT NULL,
  "registration_id" TEXT NOT NULL,
  "field" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "label" TEXT NOT NULL DEFAULT '',
  "section" TEXT NOT NULL DEFAULT '',
  "storage_key" TEXT NOT NULL,
  "content_type" TEXT NOT NULL,
  "size" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "remarks" TEXT,
  "reviewed_by_id" TEXT,
  "reviewed_by_name" TEXT,
  "reviewed_at" TIMESTAMP(3),
  "superseded_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "placement_documents_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "placement_documents_college_id_registration_id_idx" ON "placement_documents"("college_id", "registration_id");
CREATE INDEX "placement_documents_registration_id_field_idx" ON "placement_documents"("registration_id", "field");
ALTER TABLE "placement_documents" ADD CONSTRAINT "placement_documents_registration_id_fkey" FOREIGN KEY ("registration_id") REFERENCES "placement_registrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Drives: 3-step form (basic details, eligibility criteria, rounds).
ALTER TABLE "placement_drives"
  ADD COLUMN "drive_mode" TEXT,
  ADD COLUMN "drive_type" TEXT,
  ADD COLUMN "held_until" TIMESTAMP(3),
  ADD COLUMN "jd_key" TEXT,
  ADD COLUMN "jd_name" TEXT,
  ADD COLUMN "about" TEXT,
  ADD COLUMN "criteria" JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN "criteria_version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "rounds" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN "target_count" INTEGER,
  ADD COLUMN "created_by_id" TEXT,
  ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Every approved student evaluated for a drive: eligibility, invitation, response, staff approval, round results.
CREATE TABLE "placement_drive_candidates" (
  "id" TEXT NOT NULL,
  "college_id" TEXT NOT NULL,
  "drive_id" TEXT NOT NULL,
  "participation_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "eligibility" TEXT NOT NULL DEFAULT 'UNABLE_TO_ASSESS',
  "reason" TEXT,
  "reasons" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "criteria_version" INTEGER NOT NULL DEFAULT 1,
  "evaluated_at" TIMESTAMP(3),
  "invite_status" TEXT NOT NULL DEFAULT 'NOT_INVITED',
  "invited_at" TIMESTAMP(3),
  "response" TEXT NOT NULL DEFAULT 'PENDING',
  "responded_at" TIMESTAMP(3),
  "staff_status" TEXT NOT NULL DEFAULT 'PENDING',
  "staff_reason" TEXT,
  "reviewed_at" TIMESTAMP(3),
  "reviewed_by_id" TEXT,
  "flagged" BOOLEAN NOT NULL DEFAULT false,
  "flag_reason" TEXT,
  "results" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "placement_drive_candidates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "placement_drive_candidates_drive_id_participation_id_key" ON "placement_drive_candidates"("drive_id", "participation_id");
CREATE INDEX "placement_drive_candidates_college_id_eligibility_idx" ON "placement_drive_candidates"("college_id", "eligibility");
CREATE INDEX "placement_drive_candidates_drive_id_eligibility_idx" ON "placement_drive_candidates"("drive_id", "eligibility");
CREATE INDEX "placement_drive_candidates_user_id_idx" ON "placement_drive_candidates"("user_id");
ALTER TABLE "placement_drive_candidates" ADD CONSTRAINT "placement_drive_candidates_drive_id_fkey" FOREIGN KEY ("drive_id") REFERENCES "placement_drives"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "placement_drive_candidates" ADD CONSTRAINT "placement_drive_candidates_participation_id_fkey" FOREIGN KEY ("participation_id") REFERENCES "placement_participation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
