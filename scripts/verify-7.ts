import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

async function main() {
  const q = (sql: string) =>
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);

  console.log("== ENUM OpnameStatus ==");
  const vals = await q(
    `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid WHERE t.typname='OpnameStatus' ORDER BY e.enumsortorder`,
  );
  console.log(vals.map((r) => r.enumlabel).join(", "));

  console.log("== COLUMNS stock_opname_sessions ==");
  for (const r of await q(
    `SELECT column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_name='stock_opname_sessions' ORDER BY ordinal_position`,
  )) {
    console.log(
      `  ${r.column_name} ${r.data_type} null=${r.is_nullable} default=${r.column_default ?? "-"}`,
    );
  }
  console.log("== COLUMNS stock_opname_lines ==");
  for (const r of await q(
    `SELECT column_name,data_type,is_nullable FROM information_schema.columns WHERE table_name='stock_opname_lines' ORDER BY ordinal_position`,
  )) {
    console.log(`  ${r.column_name} ${r.data_type} null=${r.is_nullable}`);
  }

  console.log("== INDEXES ==");
  for (const r of await q(
    `SELECT indexname,indexdef FROM pg_indexes WHERE tablename IN ('stock_opname_sessions','stock_opname_lines') ORDER BY indexname`,
  )) {
    console.log(`  ${r.indexname}: ${r.indexdef}`);
  }

  console.log("== PARTIAL UNIQUE INDEX STATE ==");
  for (const r of await q(
    `SELECT c.relname, i.indisvalid, i.indisready, pg_get_expr(i.indpred,i.indrelid) AS pred
     FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
     WHERE c.relname='stock_opname_sessions_active_warehouse_idx'`,
  )) {
    console.log(
      `  ${r.relname} valid=${r.indisvalid} ready=${r.indisready} pred=${r.pred}`,
    );
  }

  console.log("== CONSTRAINTS ==");
  for (const r of await q(
    `SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def
     FROM pg_constraint
     WHERE conrelid IN ('stock_opname_sessions'::regclass,'stock_opname_lines'::regclass)
     ORDER BY tbl, conname`,
  )) {
    console.log(`  ${r.tbl} ${r.conname}: ${r.def}`);
  }

  console.log("== ROW COUNTS (must be 0) ==");
  const rows = await q(
    `SELECT (SELECT count(*)::int FROM stock_opname_sessions) AS sessions,
            (SELECT count(*)::int FROM stock_opname_lines) AS lines`,
  );
  console.log(`  sessions=${rows[0].sessions} lines=${rows[0].lines}`);

  console.log("== BASELINES ==");
  for (const t of [
    "companies",
    "users",
    "sales",
    "purchases",
    "products",
    "accounts",
    "account_mappings",
    "warehouses",
    "journal_entries",
    "stock_movements",
    "product_stocks",
    "stock_transfers",
    "audit_logs",
  ]) {
    const r = await q(`SELECT count(*)::int AS c FROM "${t}"`);
    console.log(`  ${t}: ${r[0].c}`);
  }

  console.log("== STOCK INVARIANT: SUM(product_stocks) vs products.stock_quantity ==");
  const mismatches = await q(
    `SELECT p.id, p.stock_quantity AS product_total,
            COALESCE(SUM(ps.quantity),0) AS stock_sum
     FROM products p
     LEFT JOIN product_stocks ps ON ps.product_id = p.id AND ps.company_id = p.company_id
     GROUP BY p.id, p.stock_quantity
     HAVING p.stock_quantity <> COALESCE(SUM(ps.quantity),0)`,
  );
  console.log(`  mismatches: ${mismatches.length}`);
  for (const m of mismatches.slice(0, 10)) {
    console.log(`    ${m.id}: product=${m.product_total} sum=${m.stock_sum}`);
  }
  const negatives = await q(
    `SELECT count(*)::int AS c FROM product_stocks WHERE quantity < 0`,
  );
  console.log(`  negative product_stocks rows: ${negatives[0].c}`);
  const negProducts = await q(
    `SELECT count(*)::int AS c FROM products WHERE stock_quantity < 0`,
  );
  console.log(`  negative products.stock_quantity rows: ${negProducts[0].c}`);

  console.log("== MAPPINGS ==");
  const mappings = await q(
    `SELECT purpose, account_id FROM account_mappings ORDER BY purpose`,
  );
  for (const m of mappings) console.log(`  ${m.purpose} -> ${m.account_id}`);
  console.log(`  total: ${mappings.length}`);

  console.log("== COSTING ==");
  const costing = await q(
    `SELECT costing_method, costing_activated_at FROM companies`,
  );
  for (const c of costing) {
    console.log(
      `  ${c.costing_method} (activated_at: ${c.costing_activated_at ?? "null"})`,
    );
  }

  console.log("== PRISMA CLIENT ACCESS ==");
  console.log(
    `  stockOpnameSession.count()=${await prisma.stockOpnameSession.count()} stockOpnameLine.count()=${await prisma.stockOpnameLine.count()}`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
