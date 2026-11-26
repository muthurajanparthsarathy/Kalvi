-- LMS: courses (tied to a subject / degree / department / batch / semester), their outline, I Do resources, We Do / You Do
-- activities with questions, students' submissions, enrolments with course roles, and bulk enrolment rules.
-- CreateTable
CREATE TABLE "lms_courses" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "subject_id" TEXT,
    "degree_id" TEXT,
    "department_id" TEXT,
    "batch_id" TEXT,
    "semester" INTEGER,
    "academic_year" TEXT,
    "level_names" TEXT[] DEFAULT ARRAY['Module', 'Submodule', 'Topic', 'Subtopic']::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms_outline_nodes" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "parent_id" TEXT,
    "level" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_outline_nodes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms_resources" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "node_id" TEXT,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "url" TEXT,
    "body" TEXT,
    "file_key" TEXT,
    "file_name" TEXT,
    "file_size" INTEGER,
    "mime_type" TEXT,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms_activities" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "node_id" TEXT,
    "phase" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "instructions" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "opens_at" TIMESTAMP(3),
    "due_at" TIMESTAMP(3),
    "allow_late" BOOLEAN NOT NULL DEFAULT true,
    "answer_text" BOOLEAN NOT NULL DEFAULT true,
    "answer_file" BOOLEAN NOT NULL DEFAULT false,
    "max_marks" DOUBLE PRECISION,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "time_limit" INTEGER,
    "show_results" TEXT NOT NULL DEFAULT 'AFTER_MARKING',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms_questions" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "activity_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "options" JSONB,
    "answer" JSONB,
    "marks" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "explanation" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms_submissions" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "activity_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "answers" JSONB,
    "text" TEXT,
    "file_key" TEXT,
    "file_name" TEXT,
    "file_size" INTEGER,
    "late" BOOLEAN NOT NULL DEFAULT false,
    "auto_score" DOUBLE PRECISION,
    "score" DOUBLE PRECISION,
    "marks" JSONB,
    "feedback" TEXT,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "graded_by_id" TEXT,
    "graded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms_enrolments" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'STUDENT',
    "rule_id" TEXT,
    "added_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lms_enrolments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lms_enrol_rules" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "people" TEXT NOT NULL DEFAULT 'STUDENTS',
    "role" TEXT NOT NULL DEFAULT 'STUDENT',
    "degree_id" TEXT,
    "department_id" TEXT,
    "batch_id" TEXT,
    "section_id" TEXT,
    "label" TEXT NOT NULL,
    "added_by_id" TEXT,
    "synced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lms_enrol_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lms_courses_college_id_status_idx" ON "lms_courses"("college_id", "status");

-- CreateIndex
CREATE INDEX "lms_courses_college_id_department_id_idx" ON "lms_courses"("college_id", "department_id");

-- CreateIndex
CREATE INDEX "lms_courses_college_id_code_idx" ON "lms_courses"("college_id", "code");

-- CreateIndex
CREATE INDEX "lms_outline_nodes_college_id_idx" ON "lms_outline_nodes"("college_id");

-- CreateIndex
CREATE INDEX "lms_outline_nodes_course_id_parent_id_sort_order_idx" ON "lms_outline_nodes"("course_id", "parent_id", "sort_order");

-- CreateIndex
CREATE INDEX "lms_resources_college_id_idx" ON "lms_resources"("college_id");

-- CreateIndex
CREATE INDEX "lms_resources_course_id_node_id_idx" ON "lms_resources"("course_id", "node_id");

-- CreateIndex
CREATE INDEX "lms_activities_college_id_idx" ON "lms_activities"("college_id");

-- CreateIndex
CREATE INDEX "lms_activities_course_id_phase_idx" ON "lms_activities"("course_id", "phase");

-- CreateIndex
CREATE INDEX "lms_questions_college_id_idx" ON "lms_questions"("college_id");

-- CreateIndex
CREATE INDEX "lms_questions_activity_id_sort_order_idx" ON "lms_questions"("activity_id", "sort_order");

-- CreateIndex
CREATE INDEX "lms_submissions_college_id_status_idx" ON "lms_submissions"("college_id", "status");

-- CreateIndex
CREATE INDEX "lms_submissions_user_id_idx" ON "lms_submissions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "lms_submissions_activity_id_user_id_attempt_key" ON "lms_submissions"("activity_id", "user_id", "attempt");

-- CreateIndex
CREATE INDEX "lms_enrolments_college_id_user_id_idx" ON "lms_enrolments"("college_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "lms_enrolments_course_id_user_id_key" ON "lms_enrolments"("course_id", "user_id");

-- CreateIndex
CREATE INDEX "lms_enrol_rules_college_id_idx" ON "lms_enrol_rules"("college_id");

-- CreateIndex
CREATE INDEX "lms_enrol_rules_course_id_idx" ON "lms_enrol_rules"("course_id");

-- AddForeignKey
ALTER TABLE "lms_courses" ADD CONSTRAINT "lms_courses_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_courses" ADD CONSTRAINT "lms_courses_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_courses" ADD CONSTRAINT "lms_courses_degree_id_fkey" FOREIGN KEY ("degree_id") REFERENCES "degrees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_courses" ADD CONSTRAINT "lms_courses_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_courses" ADD CONSTRAINT "lms_courses_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_outline_nodes" ADD CONSTRAINT "lms_outline_nodes_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_outline_nodes" ADD CONSTRAINT "lms_outline_nodes_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "lms_outline_nodes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_resources" ADD CONSTRAINT "lms_resources_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_resources" ADD CONSTRAINT "lms_resources_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "lms_outline_nodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_activities" ADD CONSTRAINT "lms_activities_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_activities" ADD CONSTRAINT "lms_activities_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "lms_outline_nodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_questions" ADD CONSTRAINT "lms_questions_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "lms_activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_submissions" ADD CONSTRAINT "lms_submissions_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "lms_activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_submissions" ADD CONSTRAINT "lms_submissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_enrolments" ADD CONSTRAINT "lms_enrolments_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_enrolments" ADD CONSTRAINT "lms_enrolments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_enrolments" ADD CONSTRAINT "lms_enrolments_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "lms_enrol_rules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_enrol_rules" ADD CONSTRAINT "lms_enrol_rules_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "lms_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

