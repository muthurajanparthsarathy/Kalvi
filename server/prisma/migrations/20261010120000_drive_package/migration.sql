-- Drive package in LPA (lakhs per annum): a fixed value (ctc_min = ctc_max) or a range; NULL = not disclosed.
ALTER TABLE "placement_drives" ADD COLUMN "ctc_min" DECIMAL(6,2);
ALTER TABLE "placement_drives" ADD COLUMN "ctc_max" DECIMAL(6,2);
