-- Platform settings (key → JSON): Kalvi's billing details for invoices, edited in the console.
-- Only this table — the shared database also holds tables this schema doesn't list (Events), which must stay.

-- CreateTable
CREATE TABLE "platform_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("key")
);

