-- Companies master: every drive belongs to a company (name, about, logo, website, contacts, address).
CREATE TABLE "placement_companies" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "about" TEXT NOT NULL DEFAULT '',
    "industry" TEXT,
    "website" TEXT,
    "logo_key" TEXT,
    "logo_name" TEXT,
    "contact_name" TEXT,
    "primary_email" TEXT,
    "primary_phone" TEXT,
    "secondary_email" TEXT,
    "secondary_phone" TEXT,
    "address_line" TEXT,
    "city" TEXT,
    "state" TEXT,
    "pincode" TEXT,
    "country" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "placement_companies_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "placement_companies_college_id_name_idx" ON "placement_companies"("college_id", "name");

ALTER TABLE "placement_companies" ADD CONSTRAINT "placement_companies_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "placement_drives" ADD COLUMN "company_id" TEXT;

CREATE INDEX "placement_drives_company_id_idx" ON "placement_drives"("company_id");

ALTER TABLE "placement_drives" ADD CONSTRAINT "placement_drives_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "placement_companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing drives: one company per distinct name in each college, then link the drives.
INSERT INTO "placement_companies" ("id", "college_id", "name", "about")
SELECT 'cmp' || substr(md5("college_id" || ':' || lower(trim("company"))), 1, 22), "college_id", min(trim("company")), coalesce(max("about"), '')
FROM "placement_drives"
GROUP BY "college_id", lower(trim("company"));

UPDATE "placement_drives" d
SET "company_id" = c."id"
FROM "placement_companies" c
WHERE c."college_id" = d."college_id" AND lower(c."name") = lower(trim(d."company"));
