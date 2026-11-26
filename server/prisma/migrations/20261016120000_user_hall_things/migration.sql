-- Hall booking: the hall tasks a person can do (pre-fills the support-team picker) — additive, no data loss.
ALTER TABLE "users" ADD COLUMN "hall_things" TEXT[] DEFAULT ARRAY[]::TEXT[];
