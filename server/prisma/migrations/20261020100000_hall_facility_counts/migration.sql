-- Facilities are counted: the college's total (Dynamic fields) and each hall's own number; approval steps remember the role people were picked from — additive.
ALTER TABLE "field_options" ADD COLUMN "quantity" INTEGER;
ALTER TABLE "halls" ADD COLUMN "facility_counts" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "hall_approval_steps" ADD COLUMN "role_id" TEXT;
