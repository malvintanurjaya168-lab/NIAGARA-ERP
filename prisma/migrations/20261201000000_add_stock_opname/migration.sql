-- CreateEnum
CREATE TYPE "OpnameStatus" AS ENUM ('DRAFT', 'COUNTING', 'REVIEW', 'POSTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "stock_opname_sessions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "opname_number" TEXT NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "status" "OpnameStatus" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "created_by_id" UUID NOT NULL,
    "counting_started_at" TIMESTAMPTZ(6),
    "submitted_at" TIMESTAMPTZ(6),
    "posted_at" TIMESTAMPTZ(6),
    "posted_by_id" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stock_opname_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_opname_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "expected_quantity" DECIMAL(18,3) NOT NULL,
    "counted_quantity" DECIMAL(18,3),
    "counted_by_id" UUID,
    "counted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stock_opname_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_opname_sessions_company_id_id_key" ON "stock_opname_sessions"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_opname_sessions_company_id_opname_number_key" ON "stock_opname_sessions"("company_id", "opname_number");

-- CreateIndex
CREATE INDEX "stock_opname_sessions_company_id_status_idx" ON "stock_opname_sessions"("company_id", "status");

-- CreateIndex
CREATE INDEX "stock_opname_sessions_company_id_warehouse_id_idx" ON "stock_opname_sessions"("company_id", "warehouse_id");

-- CreateIndex
CREATE INDEX "stock_opname_sessions_company_id_created_at_idx" ON "stock_opname_sessions"("company_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "stock_opname_lines_session_id_product_id_key" ON "stock_opname_lines"("session_id", "product_id");

-- CreateIndex
CREATE INDEX "stock_opname_lines_company_id_product_id_idx" ON "stock_opname_lines"("company_id", "product_id");

-- AddForeignKey
ALTER TABLE "stock_opname_sessions" ADD CONSTRAINT "stock_opname_sessions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_opname_sessions" ADD CONSTRAINT "stock_opname_sessions_warehouse_fkey" FOREIGN KEY ("company_id", "warehouse_id") REFERENCES "warehouses"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_opname_sessions" ADD CONSTRAINT "stock_opname_sessions_created_by_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_opname_sessions" ADD CONSTRAINT "stock_opname_sessions_posted_by_fkey" FOREIGN KEY ("posted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_opname_sessions" ADD CONSTRAINT "stock_opname_sessions_cancelled_by_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_opname_lines" ADD CONSTRAINT "stock_opname_lines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_opname_lines" ADD CONSTRAINT "stock_opname_lines_session_fkey" FOREIGN KEY ("company_id", "session_id") REFERENCES "stock_opname_sessions"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_opname_lines" ADD CONSTRAINT "stock_opname_lines_product_fkey" FOREIGN KEY ("company_id", "product_id") REFERENCES "products"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_opname_lines" ADD CONSTRAINT "stock_opname_lines_counted_by_fkey" FOREIGN KEY ("counted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Nonnegative quantity constraints.
ALTER TABLE "stock_opname_sessions"
    ADD CONSTRAINT "stock_opname_sessions_status_valid" CHECK ("status" IN ('DRAFT','COUNTING','REVIEW','POSTED','CANCELLED'));

ALTER TABLE "stock_opname_lines"
    ADD CONSTRAINT "stock_opname_lines_expected_nonneg" CHECK ("expected_quantity" >= 0),
    ADD CONSTRAINT "stock_opname_lines_counted_nonneg" CHECK ("counted_quantity" IS NULL OR "counted_quantity" >= 0);

-- At most one active count session (COUNTING or REVIEW) per warehouse.
-- DRAFT sessions never lock; POSTED/CANCELLED release the warehouse.
CREATE UNIQUE INDEX "stock_opname_sessions_active_warehouse_idx"
    ON "stock_opname_sessions"("company_id", "warehouse_id")
    WHERE "status" IN ('COUNTING', 'REVIEW');
