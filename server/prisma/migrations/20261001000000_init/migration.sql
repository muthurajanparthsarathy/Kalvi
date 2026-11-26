-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "CollegeStage" AS ENUM ('DRAFT', 'INVITED', 'INVITE_EXPIRED', 'SETTING_UP', 'READY', 'LIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('DRAFT', 'TRIAL', 'ACTIVE', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BillingCycle" AS ENUM ('ANNUAL', 'SEMESTER', 'MONTHLY');

-- CreateEnum
CREATE TYPE "PricingModel" AS ENUM ('PER_STUDENT', 'PER_PERSON', 'PER_RESIDENT', 'FLAT');

-- CreateEnum
CREATE TYPE "SubscriptionItemStatus" AS ENUM ('TRIAL', 'ACTIVE', 'REQUESTED', 'DECLINED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PersonKind" AS ENUM ('STUDENT', 'FACULTY', 'STAFF');

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('NOT_INVITED', 'INVITED', 'ACTIVE', 'BOUNCED', 'DISABLED');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('FEMALE', 'MALE', 'OTHER');

-- CreateEnum
CREATE TYPE "DataScope" AS ENUM ('OWN', 'SECTION', 'DEPARTMENT', 'DEGREE', 'COLLEGE');

-- CreateEnum
CREATE TYPE "AccessLevel" AS ENUM ('NONE', 'VIEW', 'CONTRIBUTE', 'MANAGE', 'FULL');

-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('UPCOMING', 'ACTIVE', 'GRADUATED');

-- CreateEnum
CREATE TYPE "TokenPurpose" AS ENUM ('ACCOUNT_INVITE', 'PASSWORD_RESET', 'COLLEGE_ADMIN_INVITE');

-- CreateEnum
CREATE TYPE "EmailStatus" AS ENUM ('QUEUED', 'SENT', 'DELIVERED', 'OPENED', 'BOUNCED', 'FAILED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('UPLOADED', 'MAPPED', 'VALIDATED', 'IMPORTING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "ParticipationStatus" AS ENUM ('NOT_DECIDED', 'INTERESTED', 'NOT_INTERESTED', 'REGISTERED', 'VERIFIED', 'APPROVED');

-- CreateEnum
CREATE TYPE "ResponseSource" AS ENUM ('EMAIL_LINK', 'STUDENT_APP', 'WEB_PORTAL', 'STAFF_ON_BEHALF', 'BULK_UPDATE', 'SYSTEM');

-- CreateEnum
CREATE TYPE "NotInterestedReason" AS ENUM ('HIGHER_STUDIES', 'GOVT_EXAM', 'ENTREPRENEURSHIP', 'ALREADY_EMPLOYED', 'GOING_ABROAD', 'PERSONAL', 'OTHER');

-- CreateEnum
CREATE TYPE "InvitationState" AS ENUM ('QUEUED', 'SENT', 'DELIVERED', 'OPENED', 'BOUNCED', 'ANSWERED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED');

-- CreateTable
CREATE TABLE "colleges" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "short_name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'Engineering',
    "city" TEXT,
    "state" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "academic_year" TEXT NOT NULL DEFAULT '2026–27',
    "logo_key" TEXT,
    "brand_color" TEXT NOT NULL DEFAULT '#1F3B6E',
    "email_domain" TEXT,
    "stage" "CollegeStage" NOT NULL DEFAULT 'DRAFT',
    "stage_changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "students_licensed" INTEGER NOT NULL DEFAULT 0,
    "active_users_7d" INTEGER NOT NULL DEFAULT 0,
    "enrolled_students" INTEGER NOT NULL DEFAULT 0,
    "setup_done" INTEGER NOT NULL DEFAULT 0,
    "account_owner" TEXT,
    "terminology_preset" TEXT NOT NULL DEFAULT 'default',
    "activated_at" TIMESTAMP(3),
    "live_at" TIMESTAMP(3),
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "colleges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "module_catalog" (
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "short_name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "pricing_model" "PricingModel" NOT NULL DEFAULT 'PER_STUDENT',
    "unit_price" INTEGER NOT NULL,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "built" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "module_catalog_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'DRAFT',
    "billing_cycle" "BillingCycle" NOT NULL DEFAULT 'ANNUAL',
    "student_count" INTEGER NOT NULL,
    "platform_fee" INTEGER NOT NULL DEFAULT 50000,
    "discount_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "gst_pct" DECIMAL(5,2) NOT NULL DEFAULT 18,
    "starts_on" TIMESTAMP(3) NOT NULL,
    "renews_on" TIMESTAMP(3) NOT NULL,
    "trial_ends_on" TIMESTAMP(3),
    "po_number" TEXT,
    "previous_acv" INTEGER,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_items" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "subscription_id" TEXT NOT NULL,
    "module_key" TEXT NOT NULL,
    "status" "SubscriptionItemStatus" NOT NULL DEFAULT 'ACTIVE',
    "pricing_model" "PricingModel" NOT NULL DEFAULT 'PER_STUDENT',
    "unit_price" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "trial_ends_on" TIMESTAMP(3),
    "prorated_amount" INTEGER,
    "requested_by_id" TEXT,
    "requested_at" TIMESTAMP(3),
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "enabled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "college_id" TEXT,
    "is_platform_admin" BOOLEAN NOT NULL DEFAULT false,
    "platform_title" TEXT,
    "kind" "PersonKind",
    "status" "AccountStatus" NOT NULL DEFAULT 'NOT_INVITED',
    "initial" TEXT,
    "roll_number" TEXT,
    "employee_id" TEXT,
    "designation" TEXT,
    "mobile" TEXT,
    "gender" "Gender",
    "degree_id" TEXT,
    "department_id" TEXT,
    "section_id" TEXT,
    "batch_id" TEXT,
    "admission_year" INTEGER,
    "invited_at" TIMESTAMP(3),
    "activated_at" TIMESTAMP(3),
    "last_active_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "token" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "access_token" TEXT,
    "refresh_token" TEXT,
    "id_token" TEXT,
    "access_token_expires_at" TIMESTAMP(3),
    "refresh_token_expires_at" TIMESTAMP(3),
    "scope" TEXT,
    "password" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verifications" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "group" TEXT NOT NULL DEFAULT 'Institution',
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_locked" BOOLEAN NOT NULL DEFAULT false,
    "module_key" TEXT,
    "template_key" TEXT,
    "scope" "DataScope" NOT NULL DEFAULT 'OWN',
    "person_kind" "PersonKind",
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "module_key" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "permission_id" TEXT NOT NULL,
    "custom" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_module_levels" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "module_key" TEXT NOT NULL,
    "level" "AccessLevel" NOT NULL DEFAULT 'NONE',
    "custom" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "role_module_levels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "department_id" TEXT,
    "degree_id" TEXT,
    "section_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "module_access" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "module_key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "source" TEXT NOT NULL DEFAULT 'role_default',
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "module_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "module_settings" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "module_key" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "module_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "degrees" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "short_name" TEXT NOT NULL,
    "duration_years" INTEGER NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'UG',
    "regulation" TEXT NOT NULL DEFAULT '2021',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "degrees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "degree_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hod_id" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "semesters" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "degree_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "term" TEXT NOT NULL,

    CONSTRAINT "semesters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batches" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "degree_id" TEXT NOT NULL,
    "admission_year" INTEGER NOT NULL,
    "end_year" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "status" "BatchStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sections" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 60,
    "advisor_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courses" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    "semester_number" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "credits" INTEGER NOT NULL DEFAULT 3,
    "kind" TEXT NOT NULL DEFAULT 'THEORY',
    "regulation" TEXT NOT NULL DEFAULT '2021',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "terminology" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "singular" TEXT NOT NULL,
    "plural" TEXT NOT NULL,
    "draft_singular" TEXT,
    "draft_plural" TEXT,
    "published_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "terminology_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "college_id" TEXT,
    "actor_id" TEXT,
    "actor_name" TEXT,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT,
    "summary" TEXT,
    "before" JSONB,
    "after" JSONB,
    "source" TEXT NOT NULL DEFAULT 'web',
    "ip" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "module_key" TEXT NOT NULL DEFAULT 'core',
    "event_key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "href" TEXT,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "action_tokens" (
    "id" TEXT NOT NULL,
    "college_id" TEXT,
    "user_id" TEXT NOT NULL,
    "purpose" "TokenPurpose" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "action_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_messages" (
    "id" TEXT NOT NULL,
    "college_id" TEXT,
    "user_id" TEXT,
    "to" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "status" "EmailStatus" NOT NULL DEFAULT 'QUEUED',
    "provider_id" TEXT,
    "error" TEXT,
    "related_type" TEXT,
    "related_id" TEXT,
    "sent_at" TIMESTAMP(3),
    "opened_at" TIMESTAMP(3),
    "bounced_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jobs" (
    "id" TEXT NOT NULL,
    "college_id" TEXT,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "run_at" TIMESTAMP(3) NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "locked_at" TIMESTAMP(3),
    "last_error" TEXT,
    "dedupe_key" TEXT,
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_views" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "user_id" TEXT,
    "resource" TEXT NOT NULL DEFAULT 'people',
    "name" TEXT NOT NULL,
    "filters" JSONB NOT NULL DEFAULT '{}',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_views_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_jobs" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "file_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'UPLOADED',
    "headers" JSONB NOT NULL DEFAULT '[]',
    "mapping" JSONB NOT NULL DEFAULT '{}',
    "summary" JSONB NOT NULL DEFAULT '{}',
    "row_count" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "placement_seasons" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "eligible_batch_ids" TEXT[],
    "window_opens_at" TIMESTAMP(3) NOT NULL,
    "window_closes_at" TIMESTAMP(3) NOT NULL,
    "reminder_days" INTEGER[] DEFAULT ARRAY[3, 7]::INTEGER[],
    "reminder_before_close" INTEGER NOT NULL DEFAULT 2,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "placement_seasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "placement_participation" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "season_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" "ParticipationStatus" NOT NULL DEFAULT 'NOT_DECIDED',
    "reason_code" "NotInterestedReason",
    "reason_note" TEXT,
    "responded_at" TIMESTAMP(3),
    "response_source" "ResponseSource",
    "actor_id" TEXT,
    "registered_at" TIMESTAMP(3),
    "verified_at" TIMESTAMP(3),
    "verified_by_id" TEXT,
    "approved_at" TIMESTAMP(3),
    "approved_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "placement_participation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "participation_events" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "participation_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "from_status" "ParticipationStatus",
    "to_status" "ParticipationStatus",
    "reason_code" "NotInterestedReason",
    "note" TEXT,
    "source" "ResponseSource",
    "actor_id" TEXT,
    "actor_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "participation_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "participation_invitations" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "participation_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "state" "InvitationState" NOT NULL DEFAULT 'QUEUED',
    "sent_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "opened_at" TIMESTAMP(3),
    "bounced_at" TIMESTAMP(3),
    "answered_at" TIMESTAMP(3),
    "reminders_sent" INTEGER NOT NULL DEFAULT 0,
    "last_reminded_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "participation_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "placement_registrations" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "participation_id" TEXT NOT NULL,
    "cgpa" DECIMAL(4,2),
    "active_backlogs" INTEGER NOT NULL DEFAULT 0,
    "tenth_pct" DECIMAL(5,2),
    "twelfth_pct" DECIMAL(5,2),
    "resume_key" TEXT,
    "resume_name" TEXT,
    "preferred_roles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "placement_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preference_requests" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "participation_id" TEXT NOT NULL,
    "to_status" "ParticipationStatus" NOT NULL,
    "reason_code" "NotInterestedReason",
    "note" TEXT,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" TEXT,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "preference_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "placement_drives" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "role" TEXT,
    "drive_date" TIMESTAMP(3) NOT NULL,
    "venue" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "applied_count" INTEGER NOT NULL DEFAULT 0,
    "opens_at" TIMESTAMP(3),
    "department_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "placement_drives_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "colleges_code_key" ON "colleges"("code");

-- CreateIndex
CREATE UNIQUE INDEX "colleges_slug_key" ON "colleges"("slug");

-- CreateIndex
CREATE INDEX "colleges_stage_idx" ON "colleges"("stage");

-- CreateIndex
CREATE INDEX "subscriptions_college_id_status_idx" ON "subscriptions"("college_id", "status");

-- CreateIndex
CREATE INDEX "subscriptions_renews_on_idx" ON "subscriptions"("renews_on");

-- CreateIndex
CREATE INDEX "subscription_items_college_id_status_idx" ON "subscription_items"("college_id", "status");

-- CreateIndex
CREATE INDEX "subscription_items_module_key_status_idx" ON "subscription_items"("module_key", "status");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_items_subscription_id_module_key_key" ON "subscription_items"("subscription_id", "module_key");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_college_id_kind_status_idx" ON "users"("college_id", "kind", "status");

-- CreateIndex
CREATE INDEX "users_college_id_department_id_idx" ON "users"("college_id", "department_id");

-- CreateIndex
CREATE INDEX "users_college_id_section_id_idx" ON "users"("college_id", "section_id");

-- CreateIndex
CREATE INDEX "users_college_id_batch_id_idx" ON "users"("college_id", "batch_id");

-- CreateIndex
CREATE INDEX "users_college_id_name_idx" ON "users"("college_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "users_college_id_roll_number_key" ON "users"("college_id", "roll_number");

-- CreateIndex
CREATE UNIQUE INDEX "users_college_id_employee_id_key" ON "users"("college_id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_key" ON "sessions"("token");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "accounts_user_id_idx" ON "accounts"("user_id");

-- CreateIndex
CREATE INDEX "verifications_identifier_idx" ON "verifications"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "roles_college_id_key_key" ON "roles"("college_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");

-- CreateIndex
CREATE INDEX "permissions_module_key_idx" ON "permissions"("module_key");

-- CreateIndex
CREATE INDEX "role_permissions_college_id_idx" ON "role_permissions"("college_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_role_id_permission_id_key" ON "role_permissions"("role_id", "permission_id");

-- CreateIndex
CREATE INDEX "role_module_levels_college_id_idx" ON "role_module_levels"("college_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_module_levels_role_id_module_key_key" ON "role_module_levels"("role_id", "module_key");

-- CreateIndex
CREATE INDEX "user_roles_college_id_role_id_idx" ON "user_roles"("college_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_roles_user_id_role_id_key" ON "user_roles"("user_id", "role_id");

-- CreateIndex
CREATE INDEX "module_access_college_id_module_key_idx" ON "module_access"("college_id", "module_key");

-- CreateIndex
CREATE UNIQUE INDEX "module_access_user_id_module_key_key" ON "module_access"("user_id", "module_key");

-- CreateIndex
CREATE UNIQUE INDEX "module_settings_college_id_module_key_key" ON "module_settings"("college_id", "module_key");

-- CreateIndex
CREATE UNIQUE INDEX "degrees_college_id_code_key" ON "degrees"("college_id", "code");

-- CreateIndex
CREATE INDEX "departments_college_id_code_idx" ON "departments"("college_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "departments_college_id_degree_id_code_key" ON "departments"("college_id", "degree_id", "code");

-- CreateIndex
CREATE INDEX "semesters_college_id_idx" ON "semesters"("college_id");

-- CreateIndex
CREATE UNIQUE INDEX "semesters_degree_id_number_key" ON "semesters"("degree_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "batches_college_id_degree_id_admission_year_key" ON "batches"("college_id", "degree_id", "admission_year");

-- CreateIndex
CREATE INDEX "sections_college_id_idx" ON "sections"("college_id");

-- CreateIndex
CREATE UNIQUE INDEX "sections_department_id_batch_id_name_key" ON "sections"("department_id", "batch_id", "name");

-- CreateIndex
CREATE INDEX "courses_college_id_department_id_semester_number_idx" ON "courses"("college_id", "department_id", "semester_number");

-- CreateIndex
CREATE UNIQUE INDEX "courses_college_id_code_key" ON "courses"("college_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "terminology_college_id_key_key" ON "terminology"("college_id", "key");

-- CreateIndex
CREATE INDEX "audit_logs_college_id_created_at_idx" ON "audit_logs"("college_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_college_id_entity_type_entity_id_idx" ON "audit_logs"("college_id", "entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_idx" ON "audit_logs"("actor_id");

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_idx" ON "notifications"("user_id", "read_at");

-- CreateIndex
CREATE INDEX "notifications_college_id_created_at_idx" ON "notifications"("college_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "action_tokens_token_hash_key" ON "action_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "action_tokens_user_id_purpose_idx" ON "action_tokens"("user_id", "purpose");

-- CreateIndex
CREATE INDEX "email_messages_college_id_created_at_idx" ON "email_messages"("college_id", "created_at");

-- CreateIndex
CREATE INDEX "email_messages_related_type_related_id_idx" ON "email_messages"("related_type", "related_id");

-- CreateIndex
CREATE UNIQUE INDEX "jobs_dedupe_key_key" ON "jobs"("dedupe_key");

-- CreateIndex
CREATE INDEX "jobs_status_run_at_idx" ON "jobs"("status", "run_at");

-- CreateIndex
CREATE INDEX "saved_views_college_id_resource_idx" ON "saved_views"("college_id", "resource");

-- CreateIndex
CREATE INDEX "import_jobs_college_id_created_at_idx" ON "import_jobs"("college_id", "created_at");

-- CreateIndex
CREATE INDEX "placement_seasons_college_id_status_idx" ON "placement_seasons"("college_id", "status");

-- CreateIndex
CREATE INDEX "placement_participation_college_id_season_id_status_idx" ON "placement_participation"("college_id", "season_id", "status");

-- CreateIndex
CREATE INDEX "placement_participation_college_id_reason_code_idx" ON "placement_participation"("college_id", "reason_code");

-- CreateIndex
CREATE UNIQUE INDEX "placement_participation_season_id_user_id_key" ON "placement_participation"("season_id", "user_id");

-- CreateIndex
CREATE INDEX "participation_events_participation_id_created_at_idx" ON "participation_events"("participation_id", "created_at");

-- CreateIndex
CREATE INDEX "participation_events_college_id_created_at_idx" ON "participation_events"("college_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "participation_invitations_token_hash_key" ON "participation_invitations"("token_hash");

-- CreateIndex
CREATE INDEX "participation_invitations_college_id_state_idx" ON "participation_invitations"("college_id", "state");

-- CreateIndex
CREATE INDEX "participation_invitations_participation_id_idx" ON "participation_invitations"("participation_id");

-- CreateIndex
CREATE UNIQUE INDEX "placement_registrations_participation_id_key" ON "placement_registrations"("participation_id");

-- CreateIndex
CREATE INDEX "preference_requests_college_id_status_idx" ON "preference_requests"("college_id", "status");

-- CreateIndex
CREATE INDEX "placement_drives_college_id_drive_date_idx" ON "placement_drives"("college_id", "drive_date");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_items" ADD CONSTRAINT "subscription_items_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_degree_id_fkey" FOREIGN KEY ("degree_id") REFERENCES "degrees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roles" ADD CONSTRAINT "roles_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_module_levels" ADD CONSTRAINT "role_module_levels_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "module_access" ADD CONSTRAINT "module_access_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "module_access" ADD CONSTRAINT "module_access_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "module_settings" ADD CONSTRAINT "module_settings_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "degrees" ADD CONSTRAINT "degrees_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_degree_id_fkey" FOREIGN KEY ("degree_id") REFERENCES "degrees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_hod_id_fkey" FOREIGN KEY ("hod_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semesters" ADD CONSTRAINT "semesters_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semesters" ADD CONSTRAINT "semesters_degree_id_fkey" FOREIGN KEY ("degree_id") REFERENCES "degrees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batches" ADD CONSTRAINT "batches_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batches" ADD CONSTRAINT "batches_degree_id_fkey" FOREIGN KEY ("degree_id") REFERENCES "degrees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sections" ADD CONSTRAINT "sections_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sections" ADD CONSTRAINT "sections_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sections" ADD CONSTRAINT "sections_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sections" ADD CONSTRAINT "sections_advisor_id_fkey" FOREIGN KEY ("advisor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "terminology" ADD CONSTRAINT "terminology_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_seasons" ADD CONSTRAINT "placement_seasons_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_participation" ADD CONSTRAINT "placement_participation_season_id_fkey" FOREIGN KEY ("season_id") REFERENCES "placement_seasons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_participation" ADD CONSTRAINT "placement_participation_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "participation_events" ADD CONSTRAINT "participation_events_participation_id_fkey" FOREIGN KEY ("participation_id") REFERENCES "placement_participation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "participation_invitations" ADD CONSTRAINT "participation_invitations_participation_id_fkey" FOREIGN KEY ("participation_id") REFERENCES "placement_participation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_registrations" ADD CONSTRAINT "placement_registrations_participation_id_fkey" FOREIGN KEY ("participation_id") REFERENCES "placement_participation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preference_requests" ADD CONSTRAINT "preference_requests_participation_id_fkey" FOREIGN KEY ("participation_id") REFERENCES "placement_participation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_drives" ADD CONSTRAINT "placement_drives_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

