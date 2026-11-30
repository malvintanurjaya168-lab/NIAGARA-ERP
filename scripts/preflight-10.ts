import "dotenv/config";
import { readFileSync } from "node:fs";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

async function main() {
  const q = (sql: string) =>
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);

  console.log("== MIGRATION FILE ==");
  const sql = readFileSync(
    "prisma/migrations/20261204000000_add_financial_statements/migration.sql",
    "utf8",
  );
  console.log(`migration.sql: ${sql.split("\n").length} lines, ${sql.length} bytes`);
  console.log(
    `creates: mappings=${sql.includes("financial_statement_account_mappings")} notes=${sql.includes("financial_statement_notes")}`,
  );

  console.log("== PENDING STATE (read-only) ==");
  const existing = await q(
    `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('financial_statement_account_mappings','financial_statement_notes')`,
  );
  console.log(`new tables already present: ${existing.length} (expected 0 before deploy)`);

  console.log("== BASELINES ==");
  const tables = [
    "companies","users","sales","purchases","purchase_receipts","products",
    "business_partners","accounts","account_mappings","warehouses",
    "journal_entries","journal_entry_lines","stock_movements","product_stocks",
    "stock_transfers","stock_opname_sessions","stock_opname_lines","audit_logs",
    "expenses","supplier_payments","supplier_payment_allocations",
    "opening_balances","opening_balance_lines",
  ];
  for (const t of tables) {
    try {
      const rows = await q(`SELECT count(*)::int AS c FROM "${t}"`);
      console.log(`  ${t}: ${rows[0].c}`);
    } catch {
      console.log(`  ${t}: <missing>`);
    }
  }

  console.log("== STOCK INVARIANTS ==");
  const mismatches = await q(
    `SELECT count(*)::int AS c FROM product_stocks ps
     JOIN products p ON p.id=ps.product_id AND p.company_id=ps.company_id
     WHERE ps.quantity <> p.stock_quantity`,
  );
  const negatives = await q(
    `SELECT count(*)::int AS c FROM product_stocks WHERE quantity < 0`,
  );
  console.log(`  stock mismatches: ${mismatches[0].c} (expect 0)`);
  console.log(`  negative stock rows: ${negatives[0].c} (expect 0)`);

  console.log("== ACCOUNT MAPPINGS (expect 6) ==");
  const maps = await q(
    `SELECT purpose, account_id FROM account_mappings ORDER BY purpose`,
  );
  for (const r of maps) console.log(`  ${r.purpose} -> ${r.account_id}`);
  console.log(`  total: ${maps.length}`);

  console.log("== COSTING ==");
  const costing = await q(
    `SELECT costing_method, costing_activated_at FROM companies LIMIT 1`,
  );
  console.log(`  ${costing[0]?.costing_method} (activated_at: ${costing[0]?.costing_activated_at ?? "null"})`);

  console.log("== PRISMA CLIENT ACCESS ==");
  try {
    console.log(
      `  financialStatementAccountMapping.count()=${await prisma.financialStatementAccountMapping.count()}, ` +
        `financialStatementNote.count()=${await prisma.financialStatementNote.count()}`,
    );
  } catch {
    console.log("  new delegates not yet queryable (tables not deployed — expected)");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
