-- Hall booking: why a hall is paused (shown to people booking) — additive.
ALTER TABLE "halls" ADD COLUMN "pause_note" TEXT;
