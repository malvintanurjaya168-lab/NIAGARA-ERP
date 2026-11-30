-- Step 13.3A: off-chain invoice hash registry (NOT a blockchain).
-- Additive only: new audit action, two enums, one new table, and a composite
-- unique target on invoice_document_versions for the tenant-safe FK.
-- All DDL is guarded so the migration can be safely retried.

-- AlterEnum: anchor registration audit action.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ANCHOR';

-- CreateEnum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DocumentAnchorStatus') THEN
    CREATE TYPE "DocumentAnchorStatus" AS ENUM ('PENDING', 'CONFIRMED', 'FAILED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AnchorProvider') THEN
    CREATE TYPE "AnchorProvider" AS ENUM ('OFFCHAIN_REGISTRY');
  END IF;
END $$;

-- Composite unique target for the tenant-safe document-version FK.
CREATE UNIQUE INDEX IF NOT EXISTS "invoice_document_versions_company_id_id_key"
  ON "invoice_document_versions" ("company_id", "id");

-- CreateTable: off-chain document anchor registry.
CREATE TABLE IF NOT EXISTS "document_anchors" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "document_version_id" UUID NOT NULL,
    "status" "DocumentAnchorStatus" NOT NULL,
    "provider" "AnchorProvider" NOT NULL,
    "chain_id" TEXT NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "anchor_tx_hash" TEXT,
    "anchored_at" TIMESTAMPTZ(6),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_anchors_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'document_anchors_company_id_fkey'
       AND conrelid = 'document_anchors'::regclass
  ) THEN
    ALTER TABLE "document_anchors"
      ADD CONSTRAINT "document_anchors_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "companies" ("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'document_anchors_document_version_fkey'
       AND conrelid = 'document_anchors'::regclass
  ) THEN
    ALTER TABLE "document_anchors"
      ADD CONSTRAINT "document_anchors_document_version_fkey"
      FOREIGN KEY ("company_id", "document_version_id")
      REFERENCES "invoice_document_versions" ("company_id", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "document_anchors_company_id_document_version_id_key"
  ON "document_anchors" ("company_id", "document_version_id");
CREATE INDEX IF NOT EXISTS "document_anchors_company_id_created_at_idx"
  ON "document_anchors" ("company_id", "created_at");
