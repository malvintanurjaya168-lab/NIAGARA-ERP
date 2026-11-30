-- Feature 19: Fixed assets & straight-line depreciation.
-- Additive only: new enums, new journal source/purpose values, two new
-- tables, composite unique target for the tenant-safe asset FK.
-- All DDL is guarded so the migration can be safely retried.

-- AlterEnum: journal source types for asset lifecycle journals.
ALTER TYPE "JournalSourceType" ADD VALUE IF NOT EXISTS 'FIXED_ASSET';
ALTER TYPE "JournalSourceType" ADD VALUE IF NOT EXISTS 'FIXED_ASSET_DEPRECIATION';
ALTER TYPE "JournalSourceType" ADD VALUE IF NOT EXISTS 'FIXED_ASSET_DISPOSAL';

-- AlterEnum: account mapping purposes for asset accounts.
ALTER TYPE "JournalAccountPurpose" ADD VALUE IF NOT EXISTS 'FIXED_ASSET';
ALTER TYPE "JournalAccountPurpose" ADD VALUE IF NOT EXISTS 'ACCUMULATED_DEPRECIATION';
ALTER TYPE "JournalAccountPurpose" ADD VALUE IF NOT EXISTS 'DEPRECIATION_EXPENSE';
ALTER TYPE "JournalAccountPurpose" ADD VALUE IF NOT EXISTS 'DISPOSAL_GAIN';
ALTER TYPE "JournalAccountPurpose" ADD VALUE IF NOT EXISTS 'DISPOSAL_LOSS';

-- CreateEnum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'FixedAssetStatus') THEN
    CREATE TYPE "FixedAssetStatus" AS ENUM ('ACTIVE', 'FULLY_DEPRECIATED', 'DISPOSED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DepreciationMethod') THEN
    CREATE TYPE "DepreciationMethod" AS ENUM ('STRAIGHT_LINE');
  END IF;
END $$;

-- CreateTable: fixed asset register.
CREATE TABLE IF NOT EXISTS "fixed_assets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "acquisition_date" DATE NOT NULL,
    "cost" DECIMAL(18,2) NOT NULL,
    "salvage_value" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "useful_life_months" INTEGER NOT NULL,
    "method" "DepreciationMethod" NOT NULL DEFAULT 'STRAIGHT_LINE',
    "monthly_depreciation" DECIMAL(18,2) NOT NULL,
    "accumulated_depreciation" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" "FixedAssetStatus" NOT NULL DEFAULT 'ACTIVE',
    "payment_method" "PaymentMethod",
    "on_credit" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "disposed_at" TIMESTAMPTZ(6),
    "disposal_date" DATE,
    "disposal_proceeds" DECIMAL(18,2),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fixed_assets_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'fixed_assets_company_id_fkey'
       AND conrelid = 'fixed_assets'::regclass
  ) THEN
    ALTER TABLE "fixed_assets"
      ADD CONSTRAINT "fixed_assets_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "companies" ("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'fixed_assets_created_by_id_fkey'
       AND conrelid = 'fixed_assets'::regclass
  ) THEN
    ALTER TABLE "fixed_assets"
      ADD CONSTRAINT "fixed_assets_created_by_id_fkey"
      FOREIGN KEY ("created_by_id") REFERENCES "users" ("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- Composite unique target for the tenant-safe fixed-asset FK.
CREATE UNIQUE INDEX IF NOT EXISTS "fixed_assets_company_id_id_key"
  ON "fixed_assets" ("company_id", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "fixed_assets_company_id_code_key"
  ON "fixed_assets" ("company_id", "code");
CREATE INDEX IF NOT EXISTS "fixed_assets_company_id_status_idx"
  ON "fixed_assets" ("company_id", "status");
CREATE INDEX IF NOT EXISTS "fixed_assets_company_id_acquisition_date_idx"
  ON "fixed_assets" ("company_id", "acquisition_date");

-- CreateTable: depreciation schedule rows (one per asset per month).
CREATE TABLE IF NOT EXISTS "fixed_asset_depreciations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "fixed_asset_id" UUID NOT NULL,
    "period_month" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "entry_date" DATE NOT NULL,
    "posted_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fixed_asset_depreciations_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'fixed_asset_depreciations_company_id_fkey'
       AND conrelid = 'fixed_asset_depreciations'::regclass
  ) THEN
    ALTER TABLE "fixed_asset_depreciations"
      ADD CONSTRAINT "fixed_asset_depreciations_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "companies" ("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'fixed_asset_depreciations_asset_fkey'
       AND conrelid = 'fixed_asset_depreciations'::regclass
  ) THEN
    ALTER TABLE "fixed_asset_depreciations"
      ADD CONSTRAINT "fixed_asset_depreciations_asset_fkey"
      FOREIGN KEY ("company_id", "fixed_asset_id")
      REFERENCES "fixed_assets" ("company_id", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'fixed_asset_depreciations_posted_by_id_fkey'
       AND conrelid = 'fixed_asset_depreciations'::regclass
  ) THEN
    ALTER TABLE "fixed_asset_depreciations"
      ADD CONSTRAINT "fixed_asset_depreciations_posted_by_id_fkey"
      FOREIGN KEY ("posted_by_id") REFERENCES "users" ("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "fixed_asset_depreciations_company_id_fixed_asset_id_period_month_key"
  ON "fixed_asset_depreciations" ("company_id", "fixed_asset_id", "period_month");
CREATE INDEX IF NOT EXISTS "fixed_asset_depreciations_company_id_period_month_idx"
  ON "fixed_asset_depreciations" ("company_id", "period_month");
