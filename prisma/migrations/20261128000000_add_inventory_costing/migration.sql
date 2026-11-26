-- ============================================================================
-- NIAGARA ERP - Inventory Costing: LAST_COST / WEIGHTED_AVERAGE / FIFO (additive)
-- ----------------------------------------------------------------------------
-- Adds company-level costing method configuration (default LAST_COST preserves
-- existing behavior), FIFO cost layers, FIFO consumption audit records, and
-- weighted-average cost balances. Adds nullable SaleItem.cost_amount as the
-- authoritative line COGS when populated.
--
-- This migration seeds NO cost data. Opening cost records are created only by
-- the explicit owner-confirmed initialization workflow.
-- ============================================================================

-- CreateEnum
CREATE TYPE "CostingMethod" AS ENUM ('LAST_COST', 'WEIGHTED_AVERAGE', 'FIFO');

-- CreateEnum
CREATE TYPE "CostLayerSource" AS ENUM ('OPENING', 'PURCHASE_RECEIPT', 'STOCK_IN', 'SALE_VOID_RETURN');

-- AlterTable: company costing configuration
ALTER TABLE "companies" ADD COLUMN "costing_method" "CostingMethod" NOT NULL DEFAULT 'LAST_COST';
ALTER TABLE "companies" ADD COLUMN "costing_activated_at" TIMESTAMPTZ(6);

-- AlterTable: authoritative line COGS (nullable; legacy rows keep snapshot math)
ALTER TABLE "sale_items" ADD COLUMN "cost_amount" DECIMAL(18,2);

-- CreateTable: FIFO cost layers (company-wide, not warehouse-specific)
CREATE TABLE "inventory_cost_layers" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "source_type" "CostLayerSource" NOT NULL,
    "source_id" UUID NOT NULL,
    "quantity_in" DECIMAL(18,3) NOT NULL,
    "quantity_remaining" DECIMAL(18,3) NOT NULL,
    "unit_cost" DECIMAL(18,6) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_cost_layers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_cost_layers_quantity_in_positive" CHECK ("quantity_in" > 0),
    CONSTRAINT "inventory_cost_layers_remaining_nonneg" CHECK ("quantity_remaining" >= 0),
    CONSTRAINT "inventory_cost_layers_remaining_within_in" CHECK ("quantity_remaining" <= "quantity_in"),
    CONSTRAINT "inventory_cost_layers_unit_cost_nonneg" CHECK ("unit_cost" >= 0)
);

-- CreateTable: FIFO consumption audit (immutable; reversals are new rows)
CREATE TABLE "inventory_cost_consumptions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "layer_id" UUID NOT NULL,
    "sale_id" UUID,
    "sale_item_id" UUID,
    "reference_type" TEXT NOT NULL,
    "reference_id" UUID NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "unit_cost" DECIMAL(18,6) NOT NULL,
    "cost_amount" DECIMAL(18,2) NOT NULL,
    "reverses_consumption_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_cost_consumptions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_cost_consumptions_quantity_positive" CHECK ("quantity" > 0),
    CONSTRAINT "inventory_cost_consumptions_unit_cost_nonneg" CHECK ("unit_cost" >= 0),
    CONSTRAINT "inventory_cost_consumptions_cost_nonneg" CHECK ("cost_amount" >= 0),
    -- Sale-linked consumptions must carry BOTH sale_id and sale_item_id;
    -- non-sale consumptions (MANUAL, STOCK_OUT, …) carry neither.
    CONSTRAINT "inventory_cost_consumptions_sale_ref_pair"
        CHECK (("sale_id" IS NULL) = ("sale_item_id" IS NULL))
);

-- CreateTable: weighted-average cost balance (company-wide per product)
CREATE TABLE "product_cost_balances" (
    "company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "average_unit_cost" DECIMAL(18,6) NOT NULL,
    "total_quantity" DECIMAL(18,3) NOT NULL,
    "total_value" DECIMAL(24,6) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_cost_balances_pkey" PRIMARY KEY ("company_id", "product_id"),
    CONSTRAINT "product_cost_balances_avg_nonneg" CHECK ("average_unit_cost" >= 0),
    CONSTRAINT "product_cost_balances_qty_nonneg" CHECK ("total_quantity" >= 0),
    CONSTRAINT "product_cost_balances_value_nonneg" CHECK ("total_value" >= 0)
);

-- CreateIndex
-- NOTE: names match Prisma-generated identifiers (Postgres 63-byte truncation).
CREATE UNIQUE INDEX "inventory_cost_layers_company_id_product_id_id_key" ON "inventory_cost_layers"("company_id", "product_id", "id");
CREATE UNIQUE INDEX "inventory_cost_layers_company_id_product_id_source_type_sou_key" ON "inventory_cost_layers"("company_id", "product_id", "source_type", "source_id");
CREATE INDEX "inventory_cost_layers_company_id_product_id_quantity_remain_idx" ON "inventory_cost_layers"("company_id", "product_id", "quantity_remaining", "received_at");

-- Two reversal FK targets: the 4-column key validates company/product/layer
-- for EVERY reversal (MATCH SIMPLE cannot skip it — no nullable columns);
-- the 6-column key additionally pins sale linkage when populated.
CREATE UNIQUE INDEX "inventory_cost_consumptions_company_product_layer_id_key" ON "inventory_cost_consumptions"("company_id", "product_id", "layer_id", "id");
CREATE UNIQUE INDEX "inventory_cost_consumptions_company_product_layer_sale_item_key" ON "inventory_cost_consumptions"("company_id", "product_id", "layer_id", "sale_id", "sale_item_id", "id");
CREATE UNIQUE INDEX "inventory_cost_consumptions_company_id_reverses_consumption_key" ON "inventory_cost_consumptions"("company_id", "reverses_consumption_id");
CREATE INDEX "inventory_cost_consumptions_company_id_product_id_idx" ON "inventory_cost_consumptions"("company_id", "product_id");
CREATE INDEX "inventory_cost_consumptions_company_id_reference_type_refer_idx" ON "inventory_cost_consumptions"("company_id", "reference_type", "reference_id");

-- Composite FK targets for consumption -> sale / sale item consistency.
CREATE UNIQUE INDEX "sales_company_id_id_key" ON "sales"("company_id", "id");
CREATE UNIQUE INDEX "sale_items_sale_id_product_id_id_key" ON "sale_items"("sale_id", "product_id", "id");

-- AddForeignKey
ALTER TABLE "inventory_cost_layers" ADD CONSTRAINT "inventory_cost_layers_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_cost_layers" ADD CONSTRAINT "inventory_cost_layers_company_id_product_id_fkey"
    FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_cost_consumptions" ADD CONSTRAINT "inventory_cost_consumptions_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_cost_consumptions" ADD CONSTRAINT "inventory_cost_consumptions_company_id_product_id_fkey"
    FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Consumption -> layer: enforces SAME company AND product AND layer.
ALTER TABLE "inventory_cost_consumptions" ADD CONSTRAINT "inventory_cost_consumptions_layer_fkey"
    FOREIGN KEY ("company_id", "product_id", "layer_id") REFERENCES "inventory_cost_layers"("company_id", "product_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Consumption -> sale: enforces the consumption's company owns the sale.
ALTER TABLE "inventory_cost_consumptions" ADD CONSTRAINT "inventory_cost_consumptions_sale_fkey"
    FOREIGN KEY ("company_id", "sale_id") REFERENCES "sales"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Consumption -> sale item: enforces the sale item belongs to the SAME sale
-- and the SAME product as the consumption, via the sale_items
-- (sale_id, product_id, id) composite key. No denormalized company_id needed
-- on sale_items — company ownership is proven through sales.company_id.
ALTER TABLE "inventory_cost_consumptions" ADD CONSTRAINT "inventory_cost_consumptions_sale_item_fkey"
    FOREIGN KEY ("sale_id", "product_id", "sale_item_id") REFERENCES "sale_items"("sale_id", "product_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Self-referencing reversal: a reversal must point at an original consumption
-- of the SAME company, product, layer, sale and sale item — i.e. it retains
-- the original sale linkage exactly. Combined with the unique index on
-- (company_id, reverses_consumption_id), an original can be restored at most
-- once at the database level.
ALTER TABLE "inventory_cost_consumptions" ADD CONSTRAINT "inventory_cost_consumptions_reversal_fkey"
    FOREIGN KEY ("company_id", "product_id", "layer_id", "sale_id", "sale_item_id", "reverses_consumption_id") REFERENCES "inventory_cost_consumptions"("company_id", "product_id", "layer_id", "sale_id", "sale_item_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Core reversal FK: no nullable columns, so MATCH SIMPLE always validates
-- that a reversal targets an original consumption of the SAME company,
-- product and layer — including non-sale reversals where sale_id and
-- sale_item_id are NULL (which would bypass the six-column FK above).
ALTER TABLE "inventory_cost_consumptions" ADD CONSTRAINT "inventory_cost_consumptions_core_reversal_fkey"
    FOREIGN KEY ("company_id", "product_id", "layer_id", "reverses_consumption_id") REFERENCES "inventory_cost_consumptions"("company_id", "product_id", "layer_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "product_cost_balances" ADD CONSTRAINT "product_cost_balances_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_cost_balances" ADD CONSTRAINT "product_cost_balances_company_id_product_id_fkey"
    FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
