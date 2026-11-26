-- Plans (Platform → Plans & pricing), features switched off per college module, the plan a subscription was sold on,
-- and the must-change-password flag for admins given a temporary password.

-- AlterTable
ALTER TABLE "subscription_items" ADD COLUMN "disabled_features" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN "plan_key" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "plans" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "modules" JSONB NOT NULL DEFAULT '[]',
    "platform_fee" INTEGER NOT NULL DEFAULT 50000,
    "trial_days" INTEGER NOT NULL DEFAULT 30,
    "max_students" INTEGER,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "plans_key_key" ON "plans"("key");
