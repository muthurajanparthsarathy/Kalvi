-- CreateTable
CREATE TABLE "section_students" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "section_id" TEXT NOT NULL,
    "semester" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "section_students_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "section_students_college_id_idx" ON "section_students"("college_id");

-- CreateIndex
CREATE INDEX "section_students_section_id_idx" ON "section_students"("section_id");

-- CreateIndex
CREATE UNIQUE INDEX "section_students_user_id_semester_key" ON "section_students"("user_id", "semester");

-- AddForeignKey
ALTER TABLE "section_students" ADD CONSTRAINT "section_students_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "section_students" ADD CONSTRAINT "section_students_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "section_students" ADD CONSTRAINT "section_students_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Everyone who has a section today starts their history with it.
INSERT INTO "section_students" ("id", "college_id", "user_id", "section_id", "semester")
SELECT 'ss' || u."id", u."college_id", u."id", u."section_id", s."semester"
FROM "users" u
JOIN "sections" s ON s."id" = u."section_id"
WHERE u."section_id" IS NOT NULL;
