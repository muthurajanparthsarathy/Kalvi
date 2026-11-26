-- AlterTable
ALTER TABLE "lms_resources" ADD COLUMN     "folder_id" TEXT;

-- CreateTable
CREATE TABLE "lms_resource_folders" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "node_id" TEXT,
    "element" TEXT,
    "parent_id" TEXT,
    "name" TEXT NOT NULL,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_resource_folders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lms_resource_folders_college_id_idx" ON "lms_resource_folders"("college_id");

-- CreateIndex
CREATE INDEX "lms_resource_folders_course_id_node_id_idx" ON "lms_resource_folders"("course_id", "node_id");

-- CreateIndex
CREATE INDEX "lms_resource_folders_parent_id_idx" ON "lms_resource_folders"("parent_id");

-- CreateIndex
CREATE INDEX "lms_resources_folder_id_idx" ON "lms_resources"("folder_id");

-- AddForeignKey
ALTER TABLE "lms_resources" ADD CONSTRAINT "lms_resources_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "lms_resource_folders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_resource_folders" ADD CONSTRAINT "lms_resource_folders_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_resource_folders" ADD CONSTRAINT "lms_resource_folders_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "lms_outline_nodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_resource_folders" ADD CONSTRAINT "lms_resource_folders_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "lms_resource_folders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

