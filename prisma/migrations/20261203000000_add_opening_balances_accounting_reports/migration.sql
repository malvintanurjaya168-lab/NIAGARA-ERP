-- AlterEnum: opening balance journal source types.
ALTER TYPE "JournalSourceType" ADD VALUE 'OPENING_BALANCE';
ALTER TYPE "JournalSourceType" ADD VALUE 'OPENING_BALANCE_VOID';

-- CreateEnum
CREATE TYPE "OpeningBalanceStatus" AS ENUM ('DRAFT', 'POSTED', 'VOIDED', 'CANCELLED');

-- CreateTable
CREATE TABLE "opening_balances" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "balance_number" TEXT NOT NULL,
    "effective_date" DATE NOT NULL,
    "memo" TEXT,
    "status" "OpeningBalanceStatus" NOT NULL DEFAULT 'DRAFT',
    "client_request_id" UUID,
    "posted_at" TIMESTAMPTZ(6),
    "posted_by_id" UUID,
    "voided_at" TIMESTAMPTZ(6),
    "voided_by_id" UUID,
    "void_reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "opening_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opening_balance_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "opening_balance_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "opening_balance_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "opening_balances_company_id_id_key" ON "opening_balances"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "opening_balances_company_id_balance_number_key" ON "opening_balances"("company_id", "balance_number");

-- CreateIndex
CREATE UNIQUE INDEX "opening_balances_company_id_client_request_id_key" ON "opening_balances"("company_id", "client_request_id");

-- CreateIndex
CREATE INDEX "opening_balances_company_id_status_idx" ON "opening_balances"("company_id", "status");

-- CreateIndex
CREATE INDEX "opening_balances_company_id_effective_date_idx" ON "opening_balances"("company_id", "effective_date");

-- CreateIndex
CREATE INDEX "opening_balances_company_id_created_at_idx" ON "opening_balances"("company_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "opening_balance_lines_company_id_id_key" ON "opening_balance_lines"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "opening_balance_lines_opening_balance_id_account_id_key" ON "opening_balance_lines"("opening_balance_id", "account_id");

-- CreateIndex
CREATE INDEX "opening_balance_lines_company_id_account_id_idx" ON "opening_balance_lines"("company_id", "account_id");

-- AddForeignKey
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_posted_by_id_fkey" FOREIGN KEY ("posted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_voided_by_id_fkey" FOREIGN KEY ("voided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_balance_lines" ADD CONSTRAINT "opening_balance_lines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_balance_lines" ADD CONSTRAINT "opening_balance_lines_company_id_opening_balance_id_fkey" FOREIGN KEY ("company_id", "opening_balance_id") REFERENCES "opening_balances"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opening_balance_lines" ADD CONSTRAINT "opening_balance_lines_company_id_account_id_fkey" FOREIGN KEY ("company_id", "account_id") REFERENCES "accounts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Nonnegative amounts, single-sided lines, lifecycle consistency.
ALTER TABLE "opening_balance_lines"
    ADD CONSTRAINT "opening_balance_lines_amounts_nonneg" CHECK ("debit" >= 0 AND "credit" >= 0),
    ADD CONSTRAINT "opening_balance_lines_single_sided" CHECK (NOT ("debit" > 0 AND "credit" > 0)),
    ADD CONSTRAINT "opening_balance_lines_has_amount" CHECK ("debit" > 0 OR "credit" > 0);

ALTER TABLE "opening_balances"
    ADD CONSTRAINT "opening_balances_status_valid" CHECK ("status" IN ('DRAFT','POSTED','VOIDED','CANCELLED')),
    ADD CONSTRAINT "opening_balances_posted_consistent" CHECK (
        ("status" = 'DRAFT' AND "posted_at" IS NULL AND "voided_at" IS NULL)
        OR ("status" = 'POSTED' AND "posted_at" IS NOT NULL AND "voided_at" IS NULL)
        OR ("status" = 'VOIDED' AND "posted_at" IS NOT NULL AND "voided_at" IS NOT NULL AND "void_reason" IS NOT NULL)
        OR ("status" = 'CANCELLED' AND "posted_at" IS NULL AND "voided_at" IS NULL)
    );

-- At most one POSTED opening balance per company. A VOIDED opening balance
-- releases the slot so a corrected one may be posted.
CREATE UNIQUE INDEX "opening_balances_posted_company_idx"
    ON "opening_balances"("company_id")
    WHERE "status" = 'POSTED';
