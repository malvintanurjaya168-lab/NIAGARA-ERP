-- ============================================================================
-- NIAGARA ERP - Purchase Management & Partial Receiving (additive)
-- ----------------------------------------------------------------------------
-- Adds purchase orders, purchase items, receipts, and receipt items.
-- Adds PurchaseStatus enum and PURCHASE_IN movement type.
--
-- All quantities are normalized to the product's base unit for stock math;
-- enteredQuantity/unitSnapshot/conversionFactorSnapshot preserve the unit the
-- buyer originally selected. Receiving increases stock through the existing
-- applyStockDelta path and records PURCHASE_IN stock movements. Product
-- purchase_price is updated to the latest received base-unit price (last
-- purchase cost model). No payment/AP tracking.
-- ============================================================================

-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "MovementType" ADD VALUE 'PURCHASE_IN';

-- CreateTable
CREATE TABLE "purchases" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "purchase_number" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "status" "PurchaseStatus" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "expected_at" TIMESTAMPTZ(6),
    "ordered_at" TIMESTAMPTZ(6),
    "received_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "created_by_id" UUID NOT NULL,
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_items" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "entered_quantity" DECIMAL(18,3) NOT NULL,
    "unit_snapshot" TEXT NOT NULL,
    "conversion_factor_snapshot" DECIMAL(18,6) NOT NULL,
    "base_quantity" DECIMAL(18,3) NOT NULL,
    "purchase_price" DECIMAL(18,2) NOT NULL,
    "base_unit_price" DECIMAL(18,2) NOT NULL,
    "line_total" DECIMAL(18,2) NOT NULL,
    "received_base_quantity" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "purchase_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "purchase_items_entered_positive" CHECK ("entered_quantity" > 0),
    CONSTRAINT "purchase_items_base_positive" CHECK ("base_quantity" > 0),
    CONSTRAINT "purchase_items_factor_positive" CHECK ("conversion_factor_snapshot" > 0),
    CONSTRAINT "purchase_items_price_nonneg" CHECK ("purchase_price" >= 0),
    CONSTRAINT "purchase_items_base_price_nonneg" CHECK ("base_unit_price" >= 0),
    CONSTRAINT "purchase_items_received_nonneg" CHECK ("received_base_quantity" >= 0),
    CONSTRAINT "purchase_items_received_within_order" CHECK ("received_base_quantity" <= "base_quantity")
);

-- CreateTable
CREATE TABLE "purchase_receipts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "receipt_number" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "received_by_id" UUID NOT NULL,
    "note" TEXT,
    "client_request_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_receipt_items" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "purchase_item_id" UUID NOT NULL,
    "entered_quantity" DECIMAL(18,3) NOT NULL,
    "unit_snapshot" TEXT NOT NULL,
    "conversion_factor_snapshot" DECIMAL(18,6) NOT NULL,
    "base_quantity" DECIMAL(18,3) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_receipt_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "purchase_receipt_items_entered_positive" CHECK ("entered_quantity" > 0),
    CONSTRAINT "purchase_receipt_items_base_positive" CHECK ("base_quantity" > 0),
    CONSTRAINT "purchase_receipt_items_factor_positive" CHECK ("conversion_factor_snapshot" > 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "purchases_company_id_id_key" ON "purchases"("company_id", "id");
CREATE UNIQUE INDEX "purchases_company_id_purchase_number_key" ON "purchases"("company_id", "purchase_number");
CREATE INDEX "purchases_company_id_status_idx" ON "purchases"("company_id", "status");
CREATE INDEX "purchases_company_id_supplier_id_idx" ON "purchases"("company_id", "supplier_id");
CREATE INDEX "purchases_company_id_created_at_idx" ON "purchases"("company_id", "created_at");

CREATE UNIQUE INDEX "purchase_items_company_id_id_key" ON "purchase_items"("company_id", "id");
CREATE UNIQUE INDEX "purchase_items_company_id_purchase_id_id_key" ON "purchase_items"("company_id", "purchase_id", "id");
CREATE UNIQUE INDEX "purchase_items_purchase_id_product_id_key" ON "purchase_items"("purchase_id", "product_id");
CREATE INDEX "purchase_items_company_id_product_id_idx" ON "purchase_items"("company_id", "product_id");

CREATE UNIQUE INDEX "purchase_receipts_company_id_id_key" ON "purchase_receipts"("company_id", "id");
CREATE UNIQUE INDEX "purchase_receipts_company_id_id_purchase_id_key" ON "purchase_receipts"("company_id", "id", "purchase_id");
CREATE UNIQUE INDEX "purchase_receipts_company_id_receipt_number_key" ON "purchase_receipts"("company_id", "receipt_number");
CREATE UNIQUE INDEX "purchase_receipts_company_id_client_request_id_key" ON "purchase_receipts"("company_id", "client_request_id");
CREATE INDEX "purchase_receipts_company_id_purchase_id_idx" ON "purchase_receipts"("company_id", "purchase_id");

CREATE UNIQUE INDEX "purchase_receipt_items_receipt_id_purchase_item_id_key" ON "purchase_receipt_items"("receipt_id", "purchase_item_id");
CREATE INDEX "purchase_receipt_items_company_id_purchase_item_id_idx" ON "purchase_receipt_items"("company_id", "purchase_item_id");
CREATE INDEX "purchase_receipt_items_company_id_purchase_id_idx" ON "purchase_receipt_items"("company_id", "purchase_id");

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_company_id_supplier_id_fkey"
    FOREIGN KEY ("company_id", "supplier_id") REFERENCES "business_partners"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_company_id_warehouse_id_fkey"
    FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_company_id_purchase_id_fkey"
    FOREIGN KEY ("company_id", "purchase_id") REFERENCES "purchases"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_company_id_product_id_fkey"
    FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_receipts" ADD CONSTRAINT "purchase_receipts_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_receipts" ADD CONSTRAINT "purchase_receipts_company_id_purchase_id_fkey"
    FOREIGN KEY ("company_id", "purchase_id") REFERENCES "purchases"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_receipts" ADD CONSTRAINT "purchase_receipts_received_by_id_fkey"
    FOREIGN KEY ("received_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_receipt_items" ADD CONSTRAINT "purchase_receipt_items_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_receipt_items" ADD CONSTRAINT "purchase_receipt_items_company_id_receipt_id_purchase_id_fkey"
    FOREIGN KEY ("company_id", "receipt_id", "purchase_id") REFERENCES "purchase_receipts"("company_id", "id", "purchase_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_receipt_items" ADD CONSTRAINT "purchase_receipt_items_company_id_purchase_id_purchase_item_id_fkey"
    FOREIGN KEY ("company_id", "purchase_id", "purchase_item_id") REFERENCES "purchase_items"("company_id", "purchase_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
