import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

async function main() {
  const q = (sql: string) =>
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);

  console.log("== A. SCHEMA: enums ==");
  const enums = await q(
    `SELECT t.typname, e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
     WHERE t.typname IN ('JournalSourceType','JournalStatus','JournalAccountPurpose')
     ORDER BY t.typname, e.enumsortorder`,
  );
  const byEnum = new Map<string, string[]>();
  for (const r of enums) {
    const list = byEnum.get(r.typname as string) ?? [];
    list.push(r.enumlabel as string);
    byEnum.set(r.typname as string, list);
  }
  for (const [name, vals] of byEnum) console.log(name, "=", vals.join(", "));

  console.log("== B. TABLES + COLUMNS ==");
  const tables = await q(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema='public' AND table_name IN
     ('journal_entries','journal_entry_lines','account_mappings') ORDER BY 1`,
  );
  console.log("tables:", tables.map((r) => r.table_name).join(", "));

  const cols = await q(
    `SELECT table_name, column_name, is_nullable, data_type
     FROM information_schema.columns WHERE table_schema='public'
     AND table_name IN ('journal_entries','journal_entry_lines','account_mappings')
     ORDER BY table_name, ordinal_position`,
  );
  for (const c of cols) {
    console.log(` ${c.table_name}.${c.column_name} ${c.data_type} null=${c.is_nullable}`);
  }

  console.log("== C. INDEXES ==");
  const idx = await q(
    `SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public'
     AND tablename IN ('journal_entries','journal_entry_lines')
     ORDER BY tablename, indexname`,
  );
  for (const r of idx) console.log(` ${r.tablename}: ${r.indexname}`);

  console.log("== D. CONSTRAINTS (FK + CHECK) ==");
  const cons = await q(
    `SELECT conrelid::regclass::text AS tbl, conname, contype::text AS contype,
            pg_get_constraintdef(oid) AS def
     FROM pg_constraint
     WHERE connamespace='public'::regnamespace
       AND conrelid::regclass::text IN ('journal_entries','journal_entry_lines','account_mappings')
     ORDER BY tbl, conname`,
  );
  for (const c of cons) {
    console.log(` ${c.tbl} ${c.conname} [${c.contype}] ${String(c.def).slice(0, 160)}`);
  }

  console.log("== E. ROW COUNTS (must all be 0) ==");
  for (const t of ["journal_entries", "journal_entry_lines", "account_mappings"]) {
    const rows = await q(`SELECT count(*)::int AS c FROM "${t}"`);
    console.log(` ${t}: ${rows[0].c}`);
  }

  console.log("== F. BASELINES ==");
  for (const t of [
    "companies","products","product_stocks","stock_movements","sales","sale_items","warehouses","accounts",
  ]) {
    const rows = await q(`SELECT count(*)::int AS c FROM "${t}"`);
    console.log(` ${t}: ${rows[0].c}`);
  }
  const saleItemsWithCost = await q(
    `SELECT count(*)::int AS c FROM sale_items WHERE cost_amount IS NOT NULL`,
  );
  console.log(" sale_items.cost_amount populated:", saleItemsWithCost[0].c);
  const costing = await q(
    `SELECT costing_method, costing_activated_at FROM companies`,
  );
  console.log(" companies costing:", JSON.stringify(costing));
  for (const t of ["inventory_cost_layers","inventory_cost_consumptions","product_cost_balances"]) {
    const rows = await q(`SELECT count(*)::int AS c FROM "${t}"`);
    console.log(` ${t}: ${rows[0].c}`);
  }

  console.log("== G. STOCK INVARIANT ==");
  const mismatches = await q(
    `SELECT count(*)::int AS c FROM (
       SELECT ps.product_id, ps.company_id, sum(ps.quantity) AS total
       FROM product_stocks ps GROUP BY ps.product_id, ps.company_id
     ) s JOIN products p ON p.id=s.product_id AND p.company_id=s.company_id
     WHERE s.total <> p.stock_quantity`,
  );
  console.log(" mismatches:", mismatches[0].c);
  const neg = await q(
    `SELECT (SELECT count(*)::int FROM product_stocks WHERE quantity<0)
          + (SELECT count(*)::int FROM products WHERE stock_quantity<0) AS c`,
  );
  console.log(" negative rows:", neg[0].c);

  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
