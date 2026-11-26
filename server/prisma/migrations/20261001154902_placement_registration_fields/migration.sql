-- AlterTable
ALTER TABLE "placement_registrations" ADD COLUMN     "linkedin" TEXT,
ADD COLUMN     "portfolio" TEXT,
ADD COLUMN     "preferred_locations" TEXT[] DEFAULT ARRAY[]::TEXT[];

