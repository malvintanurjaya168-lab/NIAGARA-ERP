import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

const NEW_TABLES = [
  "company_tax_profiles",
  "tax_rules",
  "tax_account_mappings",
  "tax_assessments",
  "tax_settlements",
  "employee_tax_profiles",
  "payroll_runs",
  "payroll_lines",
  "tax_withholdings",
];

async function main() {
  const q = (sql: string) =>
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);

  console.log("== TABLE COLUMNS ==");
  for (const t of NEW_TABLES) {
    const rows = await q(
      `SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='${t}' ORDER BY ordinal_position`,
    );
    console.log(`-- ${t} (${rows.length} columns): ${rows.map((r) => r.column_name).join(", ")}`);
  }

  console.log("== NEW COLUMNS ON EXISTING TABLES ==");
  const expected: [string, string[]][] = [
    ["products", ["tax_category", "price_includes_vat"]],
    ["sales", ["output_vat_total"]],
    ["sale_items", ["vat_amount", "net_amount", "vat_rate", "dpp_method"]],
    ["business_partners", ["npwp", "pph23_exempt"]],
    ["purchase_receipts", ["input_vat_amount", "vat_recoverable", "tax_invoice_number", "tax_invoice_date"]],
    ["supplier_payments", ["pph23_object_key", "pph23_base", "pph23_amount"]],
    ["expenses", ["partner_id", "pph23_object_key", "pph23_base", "pph23_amount"]],
  ];
  for (const [table, cols] of expected) {
    const rows = await q(
      `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='${table}' AND column_name = ANY(ARRAY[${cols.map((c) => `'${c}'`).join(",")}]::text[])`,
    );
    const found = new Set(rows.map((r) => r.column_name));
    const missing = cols.filter((c) => !found.has(c));
    console.log(`  ${table}: ${missing.length === 0 ? "all present" : `MISSING ${missing.join(",")}`}`);
  }

  console.log("== INDEXES / CONSTRAINTS ==");
  const indexes = await q(
    `SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename = ANY(ARRAY[${NEW_TABLES.map((t) => `'${t}'`).join(",")}]::text[]) ORDER BY tablename, indexname`,
  );
  for (const r of indexes) {
    console.log(`  ${r.tablename}.${r.indexname}`);
    console.log(`    ${r.indexdef}`);
  }
  const idxValid = await q(
    `SELECT c.relname AS index_name, i.indisvalid, i.indisready
     FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
     JOIN pg_class t ON t.oid=i.indrelid
     WHERE t.relname = ANY(ARRAY[${NEW_TABLES.map((t) => `'${t}'`).join(",")}]::text[])
     ORDER BY c.relname`,
  );
  const bad = idxValid.filter((r) => !r.indisvalid || !r.indisready);
  console.log(`  indexes checked: ${idxValid.length}, invalid/not-ready: ${bad.length}`);

  console.log("== FOREIGN KEYS ==");
  const fks = await q(
    `SELECT conname, conrelid::regclass::text AS tbl, pg_get_constraintdef(oid) AS def
     FROM pg_constraint
     WHERE contype='f' AND conrelid::regclass::text = ANY(ARRAY[${NEW_TABLES.map((t) => `'${t}'`).join(",")}]::text[])
     ORDER BY conname`,
  );
  for (const r of fks) {
    console.log(`  ${r.tbl}: ${r.conname}`);
    console.log(`    ${r.def}`);
  }
  const expenseFk = await q(
    `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
     WHERE contype='f' AND conrelid='expenses'::regclass AND conname LIKE '%partner%'`,
  );
  for (const r of expenseFk) {
    console.log(`  expenses: ${r.conname}`);
    console.log(`    ${r.def}`);
  }

  console.log("== ROW COUNTS ==");
  for (const t of NEW_TABLES) {
    const rows = await q(`SELECT count(*)::int AS c FROM "${t}"`);
    console.log(`  ${t}: ${rows[0].c}`);
  }
  const ruleRows = await q(
    `SELECT tax_type, object_key, count(*)::int AS c FROM tax_rules GROUP BY tax_type, object_key ORDER BY tax_type, object_key`,
  );
  console.log("  tax_rules seeded:");
  for (const r of ruleRows) console.log(`    ${r.tax_type}/${r.object_key}: ${r.c}`);

  console.log("== BASELINES ==");
  const tables = [
    "companies","users","sales","sale_items","purchases","purchase_receipts",
    "products","business_partners","accounts","account_mappings","warehouses",
    "journal_entries","journal_entry_lines","stock_movements","product_stocks",
    "audit_logs","expenses","supplier_payments","opening_balances",
    "financial_statement_account_mappings","financial_statement_notes",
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
    `  taxRule.count()=${await prisma.taxRule.count()}, ` +
      `companyTaxProfile.count()=${await prisma.companyTaxProfile.count()}, ` +
      `payrollRun.count()=${await prisma.payrollRun.count()}, ` +
      `journalEntry.count()=${await prisma.journalEntry.count()}`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
