import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

async function main() {
  const q = (sql: string) =>
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);

  console.log("== OBJECT CONFLICTS (all must be 0) ==");
  for (const t of [
    "inventory_cost_layers",
    "inventory_cost_consumptions",
    "product_cost_balances",
  ]) {
    const rows = await q(
      `SELECT count(*)::int AS c FROM information_schema.tables WHERE table_schema='public' AND table_name='${t}'`,
    );
    console.log(`table ${t}: ${rows[0].c}`);
  }
  for (const e of ["CostingMethod", "CostLayerSource"]) {
    const rows = await q(
      `SELECT count(*)::int AS c FROM pg_type WHERE typname='${e}'`,
    );
    console.log(`enum ${e}: ${rows[0].c}`);
  }
  const cols = await q(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema='public' AND (
       (table_name='companies' AND column_name IN ('costing_method','costing_activated_at'))
       OR (table_name='sale_items' AND column_name='cost_amount')
     )`,
  );
  console.log("conflicting new columns:", cols.length, cols);

  console.log("== FK TARGETS ==");
  for (const [t, idx] of [
    ["companies", "companies_pkey"],
    ["products", "products_company_id_id_key"],
    ["sale_items", "sale_items_pkey"],
  ]) {
    const rows = await q(
      `SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='${t}' AND indexname='${idx}'`,
    );
    console.log(`${t}:`, rows[0]?.indexdef ?? "MISSING");
  }

  console.log("== BASELINES ==");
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

  console.log("== STOCK INVARIANT ==");
  const mismatch = await q(
    `SELECT COUNT(*)::int AS c FROM products p
     WHERE p.stock_quantity <> COALESCE((
       SELECT SUM(ps.quantity) FROM product_stocks ps
       WHERE ps.company_id = p.company_id AND ps.product_id = p.id
     ), 0)`,
  );
  console.log("stock invariant mismatches:", mismatch[0].c);

  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
