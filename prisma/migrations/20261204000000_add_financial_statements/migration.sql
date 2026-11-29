-- CreateTable: configurable COA-account → financial-statement-line mapping.
CREATE TABLE "financial_statement_account_mappings" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "statement_line" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "financial_statement_account_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable: CALK narrative notes, one row per section per company.
CREATE TABLE "financial_statement_notes" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "section_key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "financial_statement_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "financial_statement_account_mappings_company_id_id_key" ON "financial_statement_account_mappings"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "financial_statement_account_mappings_company_id_account_id_key" ON "financial_statement_account_mappings"("company_id", "account_id");

-- CreateIndex
CREATE INDEX "financial_statement_account_mappings_company_id_statement_line_idx" ON "financial_statement_account_mappings"("company_id", "statement_line");

-- CreateIndex
CREATE UNIQUE INDEX "financial_statement_notes_company_id_id_key" ON "financial_statement_notes"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "financial_statement_notes_company_id_section_key_key" ON "financial_statement_notes"("company_id", "section_key");

-- AddForeignKey
ALTER TABLE "financial_statement_account_mappings" ADD CONSTRAINT "financial_statement_account_mappings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_statement_account_mappings" ADD CONSTRAINT "financial_statement_account_mappings_company_id_account_id_fkey" FOREIGN KEY ("company_id", "account_id") REFERENCES "accounts"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_statement_notes" ADD CONSTRAINT "financial_statement_notes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_statement_notes" ADD CONSTRAINT "financial_statement_notes_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
