-- Dynamic fields: admin-managed dropdown values per college (Industries, Job roles …).
CREATE TABLE "field_options" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMP(3),
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "field_options_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "field_options_college_id_kind_idx" ON "field_options"("college_id", "kind");

ALTER TABLE "field_options" ADD CONSTRAINT "field_options_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A company can be in several industries; `industry` keeps a comma-joined copy for lists and search.
ALTER TABLE "placement_companies" ADD COLUMN "industries" TEXT[] DEFAULT ARRAY[]::TEXT[];
UPDATE "placement_companies" SET "industries" = ARRAY["industry"] WHERE "industry" IS NOT NULL AND "industry" <> '';
