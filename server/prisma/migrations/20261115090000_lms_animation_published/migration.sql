-- Animation studio: the published copy students step through.
ALTER TABLE "lms_animations" ADD COLUMN IF NOT EXISTS "published_doc" JSONB;
ALTER TABLE "lms_animations" ADD COLUMN IF NOT EXISTS "published_at" TIMESTAMP(3);
