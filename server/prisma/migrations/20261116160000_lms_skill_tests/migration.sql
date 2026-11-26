-- CreateTable
CREATE TABLE "lms_skill_questions" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "node_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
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
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_skill_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms_skill_attempts" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "node_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "answers" JSONB NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "total" DOUBLE PRECISION NOT NULL,
    "correct" INTEGER NOT NULL,
    "questions" INTEGER NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lms_skill_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lms_skill_questions_college_id_idx" ON "lms_skill_questions"("college_id");

-- CreateIndex
CREATE INDEX "lms_skill_questions_course_id_node_id_sort_order_idx" ON "lms_skill_questions"("course_id", "node_id", "sort_order");

-- CreateIndex
CREATE INDEX "lms_skill_attempts_college_id_idx" ON "lms_skill_attempts"("college_id");

-- CreateIndex
CREATE INDEX "lms_skill_attempts_course_id_node_id_user_id_idx" ON "lms_skill_attempts"("course_id", "node_id", "user_id");

-- AddForeignKey
ALTER TABLE "lms_skill_questions" ADD CONSTRAINT "lms_skill_questions_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_skill_questions" ADD CONSTRAINT "lms_skill_questions_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "lms_outline_nodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_skill_attempts" ADD CONSTRAINT "lms_skill_attempts_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_skill_attempts" ADD CONSTRAINT "lms_skill_attempts_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "lms_outline_nodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
