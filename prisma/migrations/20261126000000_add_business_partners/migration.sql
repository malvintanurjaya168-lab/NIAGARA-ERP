-- ============================================================================
-- NIAGARA ERP - Business partners (additive)
-- ----------------------------------------------------------------------------
-- Adds the PartnerType enum and the business_partners table for unified
-- customer/supplier contact management. Fully additive: creates one enum
-- type and one new table; no existing table, column, or row is modified.
-- ============================================================================

-- CreateEnum
CREATE TYPE "PartnerType" AS ENUM ('CUSTOMER', 'SUPPLIER', 'BOTH');

-- CreateTable
CREATE TABLE "business_partners" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "partner_type" "PartnerType" NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "business_partners_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "business_partners_company_id_id_key" ON "business_partners"("company_id", "id");

-- CreateIndex (PostgreSQL unique indexes treat NULLs as distinct, so
-- multiple partners with NULL code per company are allowed)
CREATE UNIQUE INDEX "business_partners_company_id_code_key" ON "business_partners"("company_id", "code");

-- CreateIndex
CREATE INDEX "business_partners_company_id_partner_type_idx" ON "business_partners"("company_id", "partner_type");

-- CreateIndex
CREATE INDEX "business_partners_company_id_is_active_idx" ON "business_partners"("company_id", "is_active");

-- AddForeignKey
ALTER TABLE "business_partners" ADD CONSTRAINT "business_partners_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
