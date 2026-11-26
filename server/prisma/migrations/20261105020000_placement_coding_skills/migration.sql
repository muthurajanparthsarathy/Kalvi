-- Placement · coding analytics: the skills a coding profile shows, for Skill gap.

-- AlterTable
ALTER TABLE "placement_coding_stats" ADD COLUMN     "skills" TEXT[] DEFAULT ARRAY[]::TEXT[];
