import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

async function main() {
  const q = (sql: string) =>
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);

  console.log("== A. SCHEMA ==");
  const enums = await q(
    `SELECT t.typname, e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
     WHERE t.typname IN ('CostingMethod','CostLayerSource') ORDER BY t.typname, e.enumsortorder`,
  );
  console.log("enums:", JSON.stringify(enums));

  const tables = await q(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema='public' AND table_name IN
     ('inventory_cost_layers','inventory_cost_consumptions','product_cost_balances') ORDER BY 1`,
  );
  console.log("new tables:", tables.map((r) => r.table_name));

  const cols = await q(
    `SELECT table_name, column_name, is_nullable, data_type
     FROM information_schema.columns WHERE table_schema='public' AND (
       (table_name='companies' AND column_name IN ('costing_method','costing_activated_at'))
       OR (table_name='sale_items' AND column_name='cost_amount')
       OR (table_name='inventory_cost_consumptions' AND column_name='sale_id')
     ) ORDER BY table_name, column_name`,
  );
  console.log("new columns:", JSON.stringify(cols));

  const colDefault = await q(
    `SELECT column_default FROM information_schema.columns
     WHERE table_schema='public' AND table_name='companies' AND column_name='costing_method'`,
  );
  console.log("costing_method default:", colDefault[0]?.column_default);

  const idx = await q(
    `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname='public'
     AND (indexname LIKE 'inventory_cost%' OR indexname LIKE 'product_cost%' OR indexname IN ('sales_company_id_id_key','sale_items_sale_id_product_id_id_key'))
     ORDER BY indexname`,
  );
  console.log(`indexes (${idx.length}):`);
  for (const r of idx) console.log(" ", r.indexname);

  const cons = await q(
    `SELECT conname, contype::text AS contype FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
     JOIN pg_namespace n ON n.oid=t.relnamespace
     WHERE n.nspname='public' AND t.relname IN
     ('inventory_cost_layers','inventory_cost_consumptions','product_cost_balances','sale_items','sales')
     AND conname LIKE '%cost%' OR conname LIKE '%reversal%' OR conname LIKE '%sale_ref%' OR conname LIKE '%sale_fkey%' OR conname LIKE '%sale_item_fkey%' OR conname LIKE '%layer_fkey%' OR conname LIKE '%company_product%'
     ORDER BY conname`,
  );
  console.log(`constraints (${cons.length}):`);
  for (const r of cons) console.log(" ", r.conname, r.contype);

  const fks = await q(
    `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
     WHERE conname IN (
       'inventory_cost_consumptions_layer_fkey',
       'inventory_cost_consumptions_sale_fkey',
       'inventory_cost_consumptions_sale_item_fkey',
       'inventory_cost_consumptions_reversal_fkey',
       'inventory_cost_consumptions_core_reversal_fkey')
     ORDER BY conname`,
  );
  console.log("key FKs:");
  for (const r of fks) console.log(" ", r.conname, "=>", r.def);

  console.log("== B. COSTING INIT SAFETY ==");
  const companies = await q(
    `SELECT costing_method, costing_activated_at FROM companies`,
  );
  console.log("companies:", JSON.stringify(companies));
  for (const t of [
    "inventory_cost_layers",
    "inventory_cost_consumptions",
    "product_cost_balances",
  ]) {
    const rows = await q(`SELECT count(*)::int AS c FROM "${t}"`);
    console.log(`${t}: ${rows[0].c}`);
  }
  const costed = await q(
    `SELECT count(*)::int AS c FROM sale_items WHERE cost_amount IS NOT NULL`,
  );
  console.log("sale_items with cost_amount:", costed[0].c);

  console.log("== C. BASELINES ==");
  for (const t of [
    "companies",
    "products",
    "product_stocks",
    "stock_movements",
    "sales",
    "sale_items",
    "warehouses",
  ]) {
    const rows = await q(`SELECT count(*)::int AS c FROM "${t}"`);
    console.log(`${t}: ${rows[0].c}`);
  }

  console.log("== D. INVENTORY INTEGRITY ==");
  const mismatch = await q(
    `SELECT COUNT(*)::int AS c FROM products p
     WHERE p.stock_quantity <> COALESCE((
       SELECT SUM(ps.quantity) FROM product_stocks ps
       WHERE ps.company_id = p.company_id AND ps.product_id = p.id
     ), 0)`,
  );
  console.log("stock invariant mismatches:", mismatch[0].c);
  const neg = await q(
    `SELECT (SELECT COUNT(*)::int FROM product_stocks WHERE quantity < 0)
          + (SELECT COUNT(*)::int FROM products WHERE stock_quantity < 0) AS c`,
  );
  console.log("negative quantities:", neg[0].c);

  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
