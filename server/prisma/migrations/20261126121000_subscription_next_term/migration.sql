-- A renewal is kept as the subscription's next term until that term starts, instead of overwriting the current one.
-- Only additions — the shared database also holds tables this schema doesn't list.

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN "next_starts_on" TIMESTAMP(3),
ADD COLUMN "next_renews_on" TIMESTAMP(3),
ADD COLUMN "next_po_number" TEXT;
