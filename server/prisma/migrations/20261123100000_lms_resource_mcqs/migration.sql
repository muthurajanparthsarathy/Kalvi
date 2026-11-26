-- Resource MCQs (LMS 10-5-2026's "Add MCQ"): questions on a resource at a page / slide / second (0: after it), and
-- students' latest answer to each.
CREATE TABLE "kalvi"."lms_resource_mcqs" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "resource_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "question" TEXT NOT NULL,
    "options" TEXT[],
    "correct" INTEGER NOT NULL,
    "explanation" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "lms_resource_mcqs_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "kalvi"."lms_resource_mcq_answers" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "mcq_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "choice" INTEGER NOT NULL,
    "correct" BOOLEAN NOT NULL,
    "tries" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "lms_resource_mcq_answers_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "lms_resource_mcqs_college_id_idx" ON "kalvi"."lms_resource_mcqs"("college_id");
CREATE INDEX "lms_resource_mcqs_resource_id_position_idx" ON "kalvi"."lms_resource_mcqs"("resource_id", "position");
CREATE UNIQUE INDEX "lms_resource_mcq_answers_mcq_id_user_id_key" ON "kalvi"."lms_resource_mcq_answers"("mcq_id", "user_id");
CREATE INDEX "lms_resource_mcq_answers_college_id_idx" ON "kalvi"."lms_resource_mcq_answers"("college_id");
CREATE INDEX "lms_resource_mcq_answers_user_id_idx" ON "kalvi"."lms_resource_mcq_answers"("user_id");
ALTER TABLE "kalvi"."lms_resource_mcqs" ADD CONSTRAINT "lms_resource_mcqs_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "kalvi"."lms_resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "kalvi"."lms_resource_mcq_answers" ADD CONSTRAINT "lms_resource_mcq_answers_mcq_id_fkey" FOREIGN KEY ("mcq_id") REFERENCES "kalvi"."lms_resource_mcqs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "kalvi"."lms_resource_mcq_answers" ADD CONSTRAINT "lms_resource_mcq_answers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "kalvi"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
