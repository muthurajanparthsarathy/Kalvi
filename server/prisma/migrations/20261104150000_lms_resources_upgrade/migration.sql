-- AlterTable
ALTER TABLE "lms_resources" ADD COLUMN     "download" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "folder" TEXT,
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "lms_resource_progress" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "resource_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "opened_at" TIMESTAMP(3),
    "last_at" TIMESTAMP(3),
    "opens" INTEGER NOT NULL DEFAULT 0,
    "done_at" TIMESTAMP(3),

    CONSTRAINT "lms_resource_progress_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lms_resource_progress_college_id_idx" ON "lms_resource_progress"("college_id");

-- CreateIndex
CREATE INDEX "lms_resource_progress_user_id_idx" ON "lms_resource_progress"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "lms_resource_progress_resource_id_user_id_key" ON "lms_resource_progress"("resource_id", "user_id");

-- AddForeignKey
ALTER TABLE "lms_resource_progress" ADD CONSTRAINT "lms_resource_progress_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "lms_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_resource_progress" ADD CONSTRAINT "lms_resource_progress_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

