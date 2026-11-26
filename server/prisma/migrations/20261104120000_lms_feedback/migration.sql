-- CreateTable
CREATE TABLE "lms_feedback_forms" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "term" TEXT NOT NULL DEFAULT 'END',
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "scale" JSONB,
    "questions" JSONB,
    "opens_at" TIMESTAMP(3),
    "closes_at" TIMESTAMP(3),
    "grace_days" INTEGER NOT NULL DEFAULT 0,
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_feedback_forms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms_feedback_responses" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "form_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "answers" JSONB NOT NULL,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lms_feedback_responses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lms_feedback_forms_college_id_idx" ON "lms_feedback_forms"("college_id");

-- CreateIndex
CREATE INDEX "lms_feedback_forms_course_id_idx" ON "lms_feedback_forms"("course_id");

-- CreateIndex
CREATE INDEX "lms_feedback_responses_college_id_idx" ON "lms_feedback_responses"("college_id");

-- CreateIndex
CREATE UNIQUE INDEX "lms_feedback_responses_form_id_user_id_key" ON "lms_feedback_responses"("form_id", "user_id");

-- AddForeignKey
ALTER TABLE "lms_feedback_forms" ADD CONSTRAINT "lms_feedback_forms_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_feedback_responses" ADD CONSTRAINT "lms_feedback_responses_form_id_fkey" FOREIGN KEY ("form_id") REFERENCES "lms_feedback_forms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_feedback_responses" ADD CONSTRAINT "lms_feedback_responses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

