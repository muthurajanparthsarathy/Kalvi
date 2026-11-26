-- Staff: full time or part time (null = not said; students never have it) — additive.
CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME');
ALTER TABLE "users" ADD COLUMN "employment" "EmploymentType";
