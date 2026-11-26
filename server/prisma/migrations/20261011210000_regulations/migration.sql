-- Regulations & curricula (additive): regulations, curricula, curriculum_courses.
-- CreateTable
CREATE TABLE "regulations" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT 'UNIVERSITY',
    "authority" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'UG',
    "mode" TEXT NOT NULL DEFAULT 'FT',
    "from_year" INTEGER NOT NULL,
    "to_year" INTEGER,
    "source_url" TEXT,
    "notes" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "regulations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "curricula" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "regulation_id" TEXT NOT NULL,
    "department_id" TEXT,
    "programme" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "source_url" TEXT,
    "file_name" TEXT,
    "fingerprint" TEXT,
    "etag" TEXT,
    "stated_credits" DOUBLE PRECISION,
    "stated_totals" JSONB,
    "semester_count" INTEGER NOT NULL DEFAULT 8,
    "checked_at" TIMESTAMP(3),
    "check_state" TEXT,
    "check_note" TEXT,
    "pending" JSONB,
    "dismissed" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "curricula_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "curriculum_courses" (
    "id" TEXT NOT NULL,
    "curriculum_id" TEXT NOT NULL,
    "semester" INTEGER,
    "group_name" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "code" TEXT NOT NULL DEFAULT '',
    "title" TEXT NOT NULL,
    "type" TEXT,
    "category" TEXT,
    "lectures" INTEGER,
    "tutorials" INTEGER,
    "practicals" INTEGER,
    "periods" INTEGER,
    "credits" DOUBLE PRECISION,
    "optional" BOOLEAN NOT NULL DEFAULT false,
    "edited" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "curriculum_courses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "regulations_college_id_idx" ON "regulations"("college_id");

-- CreateIndex
CREATE UNIQUE INDEX "regulations_college_id_code_level_mode_key" ON "regulations"("college_id", "code", "level", "mode");

-- CreateIndex
CREATE INDEX "curricula_college_id_idx" ON "curricula"("college_id");

-- CreateIndex
CREATE INDEX "curricula_regulation_id_idx" ON "curricula"("regulation_id");

-- CreateIndex
CREATE INDEX "curricula_department_id_idx" ON "curricula"("department_id");

-- CreateIndex
CREATE INDEX "curriculum_courses_curriculum_id_semester_idx" ON "curriculum_courses"("curriculum_id", "semester");

-- AddForeignKey
ALTER TABLE "regulations" ADD CONSTRAINT "regulations_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "curricula" ADD CONSTRAINT "curricula_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "curricula" ADD CONSTRAINT "curricula_regulation_id_fkey" FOREIGN KEY ("regulation_id") REFERENCES "regulations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "curricula" ADD CONSTRAINT "curricula_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "curriculum_courses" ADD CONSTRAINT "curriculum_courses_curriculum_id_fkey" FOREIGN KEY ("curriculum_id") REFERENCES "curricula"("id") ON DELETE CASCADE ON UPDATE CASCADE;

