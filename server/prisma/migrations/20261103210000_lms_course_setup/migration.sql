-- AlterTable
ALTER TABLE "lms_courses" ADD COLUMN     "image_key" TEXT,
ADD COLUMN     "image_name" TEXT,
ADD COLUMN     "languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "level" TEXT,
ADD COLUMN     "pedagogy" JSONB,
ADD COLUMN     "resource_types" JSONB;

-- AlterTable
ALTER TABLE "lms_outline_nodes" ADD COLUMN     "difficulty" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "hours" JSONB,
ADD COLUMN     "skills" TEXT[] DEFAULT ARRAY[]::TEXT[];

