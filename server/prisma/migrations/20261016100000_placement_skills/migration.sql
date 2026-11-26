-- Placement: skills a drive needs, and each job role's skill set (Skill gap analyzer) — additive.
ALTER TABLE "placement_drives" ADD COLUMN "skills" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE TABLE "placement_role_skills" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updated_by_id" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "placement_role_skills_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "placement_role_skills_college_id_role_key" ON "placement_role_skills"("college_id", "role");
