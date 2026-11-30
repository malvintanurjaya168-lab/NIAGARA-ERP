-- Step 13.1: Commercial invoice documents (NOT Faktur Pajak).
-- Additive only: new audit actions, optional sale customer snapshot columns,
-- and three new tables (logical invoice, immutable document versions,
-- monthly invoice-number counters). No existing rows are modified.
--
-- All DDL is guarded (IF NOT EXISTS / definition-checked DO blocks) so the
-- migration can be safely retried after a partial application.

-- AlterEnum: document lifecycle audit actions.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'GENERATE';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DOWNLOAD';

-- AlterTable: optional POS customer + display snapshots on sales.
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "customer_id" UUID;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "customer_name_snapshot" TEXT;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "customer_address_snapshot" TEXT;
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "customer_npwp_snapshot" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'sales_customer_fkey'
       AND conrelid = 'sales'::regclass
  ) THEN
    ALTER TABLE "sales"
      ADD CONSTRAINT "sales_customer_fkey"
      FOREIGN KEY ("company_id", "customer_id")
      REFERENCES "business_partners" ("company_id", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "sales_company_id_customer_id_idx"
  ON "sales" ("company_id", "customer_id");

-- CreateTable: logical invoice identity (one per sale per company).
CREATE TABLE IF NOT EXISTS "sale_invoices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "invoice_number" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_invoices_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'sale_invoices_company_id_fkey'
       AND conrelid = 'sale_invoices'::regclass
  ) THEN
    ALTER TABLE "sale_invoices"
      ADD CONSTRAINT "sale_invoices_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "companies" ("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'sale_invoices_sale_fkey'
       AND conrelid = 'sale_invoices'::regclass
  ) THEN
    ALTER TABLE "sale_invoices"
      ADD CONSTRAINT "sale_invoices_sale_fkey"
      FOREIGN KEY ("company_id", "sale_id") REFERENCES "sales" ("company_id", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'sale_invoices_created_by_id_fkey'
       AND conrelid = 'sale_invoices'::regclass
  ) THEN
    ALTER TABLE "sale_invoices"
      ADD CONSTRAINT "sale_invoices_created_by_id_fkey"
      FOREIGN KEY ("created_by_id") REFERENCES "users" ("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "sale_invoices_company_id_sale_id_key"
  ON "sale_invoices" ("company_id", "sale_id");
CREATE UNIQUE INDEX IF NOT EXISTS "sale_invoices_company_id_invoice_number_key"
  ON "sale_invoices" ("company_id", "invoice_number");
CREATE UNIQUE INDEX IF NOT EXISTS "sale_invoices_company_id_id_key"
  ON "sale_invoices" ("company_id", "id");
CREATE INDEX IF NOT EXISTS "sale_invoices_company_id_created_at_idx"
  ON "sale_invoices" ("company_id", "created_at");

-- CreateTable: immutable document versions.
CREATE TABLE IF NOT EXISTS "invoice_document_versions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoice_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status_snapshot" "SaleStatus" NOT NULL,
    "snapshot_json" JSONB NOT NULL,
    "snapshot_sha256" TEXT NOT NULL,
    "pdf_sha256" TEXT NOT NULL,
    "storage_path" TEXT NOT NULL,
    "generator_version" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_document_versions_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'invoice_document_versions_invoice_id_fkey'
       AND conrelid = 'invoice_document_versions'::regclass
  ) THEN
    ALTER TABLE "invoice_document_versions"
      ADD CONSTRAINT "invoice_document_versions_invoice_id_fkey"
      FOREIGN KEY ("invoice_id") REFERENCES "sale_invoices" ("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'invoice_document_versions_company_id_fkey'
       AND conrelid = 'invoice_document_versions'::regclass
  ) THEN
    ALTER TABLE "invoice_document_versions"
      ADD CONSTRAINT "invoice_document_versions_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "companies" ("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'invoice_document_versions_created_by_id_fkey'
       AND conrelid = 'invoice_document_versions'::regclass
  ) THEN
    ALTER TABLE "invoice_document_versions"
      ADD CONSTRAINT "invoice_document_versions_created_by_id_fkey"
      FOREIGN KEY ("created_by_id") REFERENCES "users" ("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "invoice_document_versions_invoice_id_version_key"
  ON "invoice_document_versions" ("invoice_id", "version");
CREATE UNIQUE INDEX IF NOT EXISTS "invoice_document_versions_company_id_storage_path_key"
  ON "invoice_document_versions" ("company_id", "storage_path");
CREATE INDEX IF NOT EXISTS "invoice_document_versions_company_id_created_at_idx"
  ON "invoice_document_versions" ("company_id", "created_at");

-- CreateTable: monthly invoice-number counters.
CREATE TABLE IF NOT EXISTS "invoice_number_counters" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "last_number" INTEGER NOT NULL,

    CONSTRAINT "invoice_number_counters_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'invoice_number_counters_company_id_fkey'
       AND conrelid = 'invoice_number_counters'::regclass
  ) THEN
    ALTER TABLE "invoice_number_counters"
      ADD CONSTRAINT "invoice_number_counters_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "companies" ("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "invoice_number_counters_company_id_period_key"
  ON "invoice_number_counters" ("company_id", "period");
