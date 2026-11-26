-- CreateTable
CREATE TABLE "lms_tab_pages" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "node_id" TEXT,
    "tab" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_tab_pages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lms_tab_pages_college_id_idx" ON "lms_tab_pages"("college_id");

-- CreateIndex
CREATE UNIQUE INDEX "lms_tab_pages_course_id_node_id_tab_key" ON "lms_tab_pages"("course_id", "node_id", "tab");

-- AddForeignKey
ALTER TABLE "lms_tab_pages" ADD CONSTRAINT "lms_tab_pages_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_tab_pages" ADD CONSTRAINT "lms_tab_pages_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "lms_outline_nodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

