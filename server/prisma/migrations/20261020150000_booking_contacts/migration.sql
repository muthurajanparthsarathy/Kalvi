-- A booking can name several contact people ([{ name, phone, role }]); contact_name / contact_phone keep the first — additive.
ALTER TABLE "hall_bookings" ADD COLUMN "contacts" JSONB NOT NULL DEFAULT '[]';
