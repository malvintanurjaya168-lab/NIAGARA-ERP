-- AlterEnum: new journal source types for expenses and supplier payments.
ALTER TYPE "JournalSourceType" ADD VALUE 'EXPENSE';
ALTER TYPE "JournalSourceType" ADD VALUE 'EXPENSE_VOID';
ALTER TYPE "JournalSourceType" ADD VALUE 'SUPPLIER_PAYMENT';
ALTER TYPE "JournalSourceType" ADD VALUE 'SUPPLIER_PAYMENT_VOID';

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('DRAFT', 'POSTED', 'VOIDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SupplierPaymentStatus" AS ENUM ('DRAFT', 'POSTED', 'VOIDED', 'CANCELLED');

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "expense_number" TEXT NOT NULL,
    "expense_account_id" UUID NOT NULL,
    "expense_date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "description" TEXT NOT NULL,
    "reference" TEXT,
    "memo" TEXT,
    "payment_method" "PaymentMethod" NOT NULL,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'DRAFT',
    "client_request_id" UUID,
    "posted_at" TIMESTAMPTZ(6),
    "posted_by_id" UUID,
    "voided_at" TIMESTAMPTZ(6),
    "voided_by_id" UUID,
    "void_reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_payments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "payment_number" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "payment_date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "payment_method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "memo" TEXT,
    "status" "SupplierPaymentStatus" NOT NULL DEFAULT 'DRAFT',
    "client_request_id" UUID,
    "posted_at" TIMESTAMPTZ(6),
    "posted_by_id" UUID,
    "voided_at" TIMESTAMPTZ(6),
    "voided_by_id" UUID,
    "void_reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "supplier_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_payment_allocations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "supplier_payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "expenses_company_id_id_key" ON "expenses"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_company_id_expense_number_key" ON "expenses"("company_id", "expense_number");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_company_id_client_request_id_key" ON "expenses"("company_id", "client_request_id");

-- CreateIndex
CREATE INDEX "expenses_company_id_status_idx" ON "expenses"("company_id", "status");

-- CreateIndex
CREATE INDEX "expenses_company_id_expense_date_idx" ON "expenses"("company_id", "expense_date");

-- CreateIndex
CREATE INDEX "expenses_company_id_expense_account_id_idx" ON "expenses"("company_id", "expense_account_id");

-- CreateIndex
CREATE INDEX "expenses_company_id_created_at_idx" ON "expenses"("company_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_company_id_id_key" ON "supplier_payments"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_company_id_payment_number_key" ON "supplier_payments"("company_id", "payment_number");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_company_id_client_request_id_key" ON "supplier_payments"("company_id", "client_request_id");

-- CreateIndex
CREATE INDEX "supplier_payments_company_id_status_idx" ON "supplier_payments"("company_id", "status");

-- CreateIndex
CREATE INDEX "supplier_payments_company_id_supplier_id_idx" ON "supplier_payments"("company_id", "supplier_id");

-- CreateIndex
CREATE INDEX "supplier_payments_company_id_payment_date_idx" ON "supplier_payments"("company_id", "payment_date");

-- CreateIndex
CREATE INDEX "supplier_payments_company_id_created_at_idx" ON "supplier_payments"("company_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payment_allocations_company_id_id_key" ON "supplier_payment_allocations"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payment_allocations_payment_id_receipt_id_key" ON "supplier_payment_allocations"("payment_id", "receipt_id");

-- CreateIndex
CREATE INDEX "supplier_payment_allocations_company_id_receipt_id_idx" ON "supplier_payment_allocations"("company_id", "receipt_id");

-- CreateIndex
CREATE INDEX "supplier_payment_allocations_company_id_payment_id_idx" ON "supplier_payment_allocations"("company_id", "payment_id");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_company_id_expense_account_id_fkey" FOREIGN KEY ("company_id", "expense_account_id") REFERENCES "accounts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_posted_by_id_fkey" FOREIGN KEY ("posted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_voided_by_id_fkey" FOREIGN KEY ("voided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_company_id_supplier_id_fkey" FOREIGN KEY ("company_id", "supplier_id") REFERENCES "business_partners"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_posted_by_id_fkey" FOREIGN KEY ("posted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_voided_by_id_fkey" FOREIGN KEY ("voided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment_allocations" ADD CONSTRAINT "supplier_payment_allocations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment_allocations" ADD CONSTRAINT "supplier_payment_allocations_company_id_payment_id_fkey" FOREIGN KEY ("company_id", "payment_id") REFERENCES "supplier_payments"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment_allocations" ADD CONSTRAINT "supplier_payment_allocations_company_id_receipt_id_fkey" FOREIGN KEY ("company_id", "receipt_id") REFERENCES "purchase_receipts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Positive monetary values and lifecycle-state sanity checks.
ALTER TABLE "expenses"
    ADD CONSTRAINT "expenses_amount_positive" CHECK ("amount" > 0),
    ADD CONSTRAINT "expenses_status_valid" CHECK ("status" IN ('DRAFT','POSTED','VOIDED','CANCELLED')),
    ADD CONSTRAINT "expenses_posted_consistent" CHECK (
        ("status" = 'DRAFT' AND "posted_at" IS NULL AND "voided_at" IS NULL)
        OR ("status" = 'POSTED' AND "posted_at" IS NOT NULL AND "voided_at" IS NULL)
        OR ("status" = 'VOIDED' AND "posted_at" IS NOT NULL AND "voided_at" IS NOT NULL AND "void_reason" IS NOT NULL)
        OR ("status" = 'CANCELLED' AND "posted_at" IS NULL AND "voided_at" IS NULL)
    );

ALTER TABLE "supplier_payments"
    ADD CONSTRAINT "supplier_payments_amount_positive" CHECK ("amount" > 0),
    ADD CONSTRAINT "supplier_payments_status_valid" CHECK ("status" IN ('DRAFT','POSTED','VOIDED','CANCELLED')),
    ADD CONSTRAINT "supplier_payments_posted_consistent" CHECK (
        ("status" = 'DRAFT' AND "posted_at" IS NULL AND "voided_at" IS NULL)
        OR ("status" = 'POSTED' AND "posted_at" IS NOT NULL AND "voided_at" IS NULL)
        OR ("status" = 'VOIDED' AND "posted_at" IS NOT NULL AND "voided_at" IS NOT NULL AND "void_reason" IS NOT NULL)
        OR ("status" = 'CANCELLED' AND "posted_at" IS NULL AND "voided_at" IS NULL)
    );

ALTER TABLE "supplier_payment_allocations"
    ADD CONSTRAINT "supplier_payment_allocations_amount_positive" CHECK ("amount" > 0);
