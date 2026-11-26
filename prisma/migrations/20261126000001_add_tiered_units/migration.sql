-- ============================================================================
-- NIAGARA ERP - Tiered units (additive)
-- ----------------------------------------------------------------------------
-- Adds the product_units table for per-product alternate units with
-- conversion factors, extends sale_items with baseQuantity and
-- conversionFactorSnapshot for historical integrity, and adds optional
-- descriptive unit columns to stock_transfer_items.
--
-- Backfill: existing sale_items rows were all sold in the product's single
-- base unit, so base_quantity = quantity and conversion_factor_snapshot = 1.
-- stock_transfer_items.quantity already stores base units; the new columns
-- stay NULL for historical rows (no entered-unit data existed).
-- ============================================================================

-- CreateTable
CREATE TABLE "product_units" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "unit" TEXT NOT NULL,
    "conversion_factor" DECIMAL(18,6) NOT NULL,
    "selling_price_override" DECIMAL(18,2),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_units_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_units_factor_positive" CHECK ("conversion_factor" > 0),
    CONSTRAINT "product_units_price_nonneg" CHECK ("selling_price_override" IS NULL OR "selling_price_override" >= 0)
);

-- AlterTable
ALTER TABLE "sale_items"
    ADD COLUMN "base_quantity" DECIMAL(18,3),
    ADD COLUMN "conversion_factor_snapshot" DECIMAL(18,6);

-- Backfill: legacy rows sold in the base unit
UPDATE "sale_items" SET
    "base_quantity" = "quantity",
    "conversion_factor_snapshot" = 1;

ALTER TABLE "sale_items"
    ALTER COLUMN "base_quantity" SET NOT NULL,
    ALTER COLUMN "conversion_factor_snapshot" SET NOT NULL,
    ALTER COLUMN "conversion_factor_snapshot" SET DEFAULT 1;

-- AlterTable
ALTER TABLE "stock_transfer_items"
    ADD COLUMN "unit_snapshot" TEXT,
    ADD COLUMN "entered_quantity" DECIMAL(18,3);

-- CreateIndex
CREATE UNIQUE INDEX "product_units_company_id_id_key" ON "product_units"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "product_units_product_id_unit_key" ON "product_units"("product_id", "unit");

-- CreateIndex
CREATE INDEX "product_units_company_id_product_id_idx" ON "product_units"("company_id", "product_id");

-- CreateIndex
CREATE INDEX "product_units_company_id_is_active_idx" ON "product_units"("company_id", "is_active");

-- Case-insensitive duplicate guard: unit labels are unique per product
-- regardless of letter case (application validation also enforces this).
CREATE UNIQUE INDEX "product_units_product_id_unit_lower_key"
    ON "product_units"("product_id", lower("unit"));

-- AddForeignKey
ALTER TABLE "product_units" ADD CONSTRAINT "product_units_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_units" ADD CONSTRAINT "product_units_company_id_product_id_fkey" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
