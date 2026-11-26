-- Invoice payments: an invoice can be paid in parts, with TDS deducted by the college; each payment is recorded, and
-- the last one can be undone. Only additions — the shared database also holds tables this schema doesn't list.

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN "amount_paid" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "tds_amount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "invoice_payments" (
    "id" TEXT NOT NULL,
    "college_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "tds" INTEGER NOT NULL DEFAULT 0,
    "mode" TEXT NOT NULL,
    "reference" TEXT,
    "paid_on" TIMESTAMP(3) NOT NULL,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "invoice_payments_invoice_id_paid_on_idx" ON "invoice_payments"("invoice_id", "paid_on");

-- CreateIndex
CREATE INDEX "invoice_payments_college_id_idx" ON "invoice_payments"("college_id");

-- AddForeignKey
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_college_id_fkey" FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Invoices already marked paid (one full payment, from before payments were recorded one by one) get that payment.
INSERT INTO "invoice_payments" ("id", "college_id", "invoice_id", "amount", "tds", "mode", "reference", "paid_on", "created_at")
SELECT 'pay_' || "id", "college_id", "id", "total", 0, 'OTHER', "payment_ref", COALESCE("paid_on", "updated_at"), "updated_at"
FROM "invoices" WHERE "status" = 'PAID';
UPDATE "invoices" SET "amount_paid" = "total" WHERE "status" = 'PAID';
