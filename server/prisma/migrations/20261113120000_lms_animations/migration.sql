-- Animation studio: editable projects, their assets, and the persistent render queue.
-- CreateTable
CREATE TABLE "lms_animations" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "node_id" TEXT,
    "element" TEXT,
    "folder_id" TEXT,
    "title" TEXT NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'MANUAL',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "aspect" TEXT NOT NULL DEFAULT '16:9',
    "schema_version" INTEGER NOT NULL DEFAULT 2,
    "doc" JSONB NOT NULL,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "resource_id" TEXT,
    "output_key" TEXT,
    "output_size" INTEGER,
    "output_revision" INTEGER,
    "generator" JSONB,
    "source_id" TEXT,
    "created_by_id" TEXT,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_animations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms_animation_assets" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "animation_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "file_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "duration_ms" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "source" TEXT NOT NULL DEFAULT 'UPLOAD',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lms_animation_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms_animation_renders" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "animation_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "progress" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "output_key" TEXT,
    "output_size" INTEGER,
    "duration_ms" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "fps" INTEGER,
    "stats" JSONB,
    "cancel_requested" BOOLEAN NOT NULL DEFAULT false,
    "heartbeat_at" TIMESTAMP(3),
    "requested_by_id" TEXT,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lms_animation_renders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lms_animations_resource_id_key" ON "lms_animations"("resource_id");

-- CreateIndex
CREATE INDEX "lms_animations_college_id_idx" ON "lms_animations"("college_id");

-- CreateIndex
CREATE INDEX "lms_animations_course_id_updated_at_idx" ON "lms_animations"("course_id", "updated_at");

-- CreateIndex
CREATE INDEX "lms_animation_assets_college_id_idx" ON "lms_animation_assets"("college_id");

-- CreateIndex
CREATE INDEX "lms_animation_assets_animation_id_idx" ON "lms_animation_assets"("animation_id");

-- CreateIndex
CREATE INDEX "lms_animation_assets_file_key_idx" ON "lms_animation_assets"("file_key");

-- CreateIndex
CREATE INDEX "lms_animation_renders_status_created_at_idx" ON "lms_animation_renders"("status", "created_at");

-- CreateIndex
CREATE INDEX "lms_animation_renders_college_id_status_idx" ON "lms_animation_renders"("college_id", "status");

-- CreateIndex
CREATE INDEX "lms_animation_renders_animation_id_created_at_idx" ON "lms_animation_renders"("animation_id", "created_at");

-- CreateIndex
CREATE INDEX "lms_animation_renders_output_key_idx" ON "lms_animation_renders"("output_key");

-- AddForeignKey
ALTER TABLE "lms_animations" ADD CONSTRAINT "lms_animations_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_animations" ADD CONSTRAINT "lms_animations_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "lms_outline_nodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_animations" ADD CONSTRAINT "lms_animations_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "lms_resources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_animation_assets" ADD CONSTRAINT "lms_animation_assets_animation_id_fkey" FOREIGN KEY ("animation_id") REFERENCES "lms_animations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_animation_renders" ADD CONSTRAINT "lms_animation_renders_animation_id_fkey" FOREIGN KEY ("animation_id") REFERENCES "lms_animations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

