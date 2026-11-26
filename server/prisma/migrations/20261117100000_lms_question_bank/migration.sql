-- LMS → Question bank: questions kept on their own (no course, subject or exercise), tagged by degree and department
-- (Academic Structure's rows, or Dynamic fields' names) or General. MCQ and programming questions only, all internal.

-- CreateTable
CREATE TABLE "lms_bank_questions" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'GENERAL',
    "degree_id" TEXT,
    "department_id" TEXT,
    "degree_name" TEXT,
    "department_name" TEXT,
    "group" TEXT NOT NULL DEFAULT 'MCQ',
    "type" TEXT NOT NULL,
    "category" TEXT,
    "prompt" TEXT NOT NULL,
    "options" JSONB,
    "answer" JSONB,
    "marks" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "difficulty" TEXT,
    "explanation" TEXT,
    "config" JSONB,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "image_key" TEXT,
    "image_name" TEXT,
    "problem_type" TEXT,
    "topics" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "time_complexity" TEXT,
    "space_complexity" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_bank_questions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lms_bank_questions_college_id_group_is_active_idx" ON "lms_bank_questions"("college_id", "group", "is_active");

-- CreateIndex
CREATE INDEX "lms_bank_questions_college_id_degree_id_idx" ON "lms_bank_questions"("college_id", "degree_id");

-- CreateIndex
CREATE INDEX "lms_bank_questions_college_id_department_id_idx" ON "lms_bank_questions"("college_id", "department_id");

-- CreateIndex
CREATE INDEX "lms_bank_questions_college_id_created_at_idx" ON "lms_bank_questions"("college_id", "created_at");

-- AddForeignKey
ALTER TABLE "lms_bank_questions" ADD CONSTRAINT "lms_bank_questions_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_bank_questions" ADD CONSTRAINT "lms_bank_questions_degree_id_fkey" FOREIGN KEY ("degree_id") REFERENCES "degrees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_bank_questions" ADD CONSTRAINT "lms_bank_questions_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "lms_bank_questions_created_by_id_idx" ON "lms_bank_questions"("created_by_id");

-- AddForeignKey
ALTER TABLE "lms_bank_questions" ADD CONSTRAINT "lms_bank_questions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
