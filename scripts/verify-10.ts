import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

async function main() {
  const q = (sql: string) =>
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);

  console.log("== TABLE COLUMNS ==");
  for (const t of ["financial_statement_account_mappings", "financial_statement_notes"]) {
    const rows = await q(
      `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='${t}' ORDER BY ordinal_position`,
    );
    console.log(`-- ${t} (${rows.length} columns)`);
    for (const r of rows) {
      console.log(
        `   ${r.column_name}: ${r.data_type} null=${r.is_nullable} default=${r.column_default ?? "-"}`,
      );
    }
  }

  console.log("== INDEXES / CONSTRAINTS ==");
  const indexes = await q(
    `SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename IN ('financial_statement_account_mappings','financial_statement_notes') ORDER BY tablename, indexname`,
  );
  for (const r of indexes) {
    console.log(`  ${r.tablename}.${r.indexname}`);
    console.log(`    ${r.indexdef}`);
  }
  const idxValid = await q(
    `SELECT c.relname AS index_name, i.indisvalid, i.indisready
     FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
     JOIN pg_class t ON t.oid=i.indrelid
     WHERE t.relname IN ('financial_statement_account_mappings','financial_statement_notes')
     ORDER BY c.relname`,
  );
  for (const r of idxValid) {
    console.log(`  validity ${r.index_name}: valid=${r.indisvalid} ready=${r.indisready}`);
  }

  console.log("== FOREIGN KEYS ==");
  const fks = await q(
    `SELECT conname, conrelid::regclass::text AS tbl,
            pg_get_constraintdef(oid) AS def
     FROM pg_constraint
     WHERE contype='f' AND conrelid::regclass::text IN
       ('financial_statement_account_mappings','financial_statement_notes')
     ORDER BY conname`,
  );
  for (const r of fks) {
    console.log(`  ${r.tbl}: ${r.conname}`);
    console.log(`    ${r.def}`);
  }

  console.log("== ROW COUNTS (expect 0) ==");
  for (const t of ["financial_statement_account_mappings", "financial_statement_notes"]) {
    const rows = await q(`SELECT count(*)::int AS c FROM "${t}"`);
    console.log(`  ${t}: ${rows[0].c}`);
  }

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
  console.log(
    `  financialStatementAccountMapping.count()=${await prisma.financialStatementAccountMapping.count()}, ` +
      `financialStatementNote.count()=${await prisma.financialStatementNote.count()}, ` +
      `journalEntry.count()=${await prisma.journalEntry.count()}`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
