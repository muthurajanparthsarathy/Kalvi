-- CreateTable
CREATE TABLE "lms_notes" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "resource_id" TEXT,
    "resource_type" TEXT,
    "page" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lms_notes_college_id_idx" ON "lms_notes"("college_id");

-- CreateIndex
CREATE INDEX "lms_notes_user_id_updated_at_idx" ON "lms_notes"("user_id", "updated_at");

-- CreateIndex
CREATE INDEX "lms_notes_user_id_resource_id_idx" ON "lms_notes"("user_id", "resource_id");

-- AddForeignKey
ALTER TABLE "lms_notes" ADD CONSTRAINT "lms_notes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
