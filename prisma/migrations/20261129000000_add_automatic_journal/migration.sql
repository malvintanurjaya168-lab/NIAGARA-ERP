-- CreateEnum
CREATE TYPE "JournalSourceType" AS ENUM ('SALE', 'SALE_VOID', 'PURCHASE_RECEIPT');

-- CreateEnum
CREATE TYPE "JournalStatus" AS ENUM ('POSTED');

-- CreateEnum
CREATE TYPE "JournalAccountPurpose" AS ENUM ('CASH_RECEIPT_CASH', 'CASH_RECEIPT_BANK_TRANSFER', 'CASH_RECEIPT_QRIS', 'CASH_RECEIPT_CARD', 'CASH_RECEIPT_E_WALLET', 'CASH_RECEIPT_DEFAULT', 'SALES_REVENUE', 'COGS', 'INVENTORY', 'ACCOUNTS_PAYABLE');

-- CreateTable
CREATE TABLE "journal_entries" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entry_number" TEXT NOT NULL,
    "entry_date" DATE NOT NULL,
    "source_type" "JournalSourceType" NOT NULL,
    "source_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "memo" TEXT,
    "status" "JournalStatus" NOT NULL DEFAULT 'POSTED',
    "reverses_entry_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entry_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "journal_entry_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "memo" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_entry_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account_mappings" (
    "company_id" UUID NOT NULL,
    "purpose" "JournalAccountPurpose" NOT NULL,
    "account_id" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "account_mappings_pkey" PRIMARY KEY ("company_id","purpose")
);

-- CreateIndex
CREATE INDEX "journal_entries_company_id_entry_date_idx" ON "journal_entries"("company_id", "entry_date");

-- CreateIndex
CREATE INDEX "journal_entries_company_id_source_type_source_id_idx" ON "journal_entries"("company_id", "source_type", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_company_id_id_key" ON "journal_entries"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_company_id_entry_number_key" ON "journal_entries"("company_id", "entry_number");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_company_id_source_type_source_id_key" ON "journal_entries"("company_id", "source_type", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_company_id_reverses_entry_id_key" ON "journal_entries"("company_id", "reverses_entry_id");

-- CreateIndex
CREATE INDEX "journal_entry_lines_company_id_account_id_idx" ON "journal_entry_lines"("company_id", "account_id");

-- CreateIndex
CREATE INDEX "journal_entry_lines_journal_entry_id_idx" ON "journal_entry_lines"("journal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_lines_company_id_journal_entry_id_id_key" ON "journal_entry_lines"("company_id", "journal_entry_id", "id");

-- RenameForeignKey

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_company_id_reverses_entry_id_fkey" FOREIGN KEY ("company_id", "reverses_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry_lines" ADD CONSTRAINT "journal_entry_lines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry_lines" ADD CONSTRAINT "journal_entry_lines_company_id_journal_entry_id_fkey" FOREIGN KEY ("company_id", "journal_entry_id") REFERENCES "journal_entries"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry_lines" ADD CONSTRAINT "journal_entry_lines_company_id_account_id_fkey" FOREIGN KEY ("company_id", "account_id") REFERENCES "accounts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_mappings" ADD CONSTRAINT "account_mappings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_mappings" ADD CONSTRAINT "account_mappings_company_id_account_id_fkey" FOREIGN KEY ("company_id", "account_id") REFERENCES "accounts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Journal line integrity: nonnegative amounts, and a line may not carry both
-- a debit and a credit. Balance (sum debit = sum credit) is asserted by the
-- posting engine inside the same transaction as the business write.
ALTER TABLE "journal_entry_lines" ADD CONSTRAINT "journal_entry_lines_amounts_check"
  CHECK ("debit" >= 0 AND "credit" >= 0 AND NOT ("debit" > 0 AND "credit" > 0));
