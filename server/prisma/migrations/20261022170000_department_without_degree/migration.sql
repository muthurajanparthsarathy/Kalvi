-- A department can stand on its own, with no degree (Office, Library, Accounts …) — for non-teaching staff. Additive:
-- existing departments keep their degree.
ALTER TABLE "departments" ALTER COLUMN "degree_id" DROP NOT NULL;
