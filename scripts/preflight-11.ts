import "dotenv/config";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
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

const NEW_COLUMNS = [
  ["products", "tax_category"],
  ["products", "price_includes_vat"],
  ["sales", "output_vat_total"],
  ["sale_items", "vat_amount"],
  ["sale_items", "net_amount"],
  ["sale_items", "vat_rate"],
  ["sale_items", "dpp_method"],
  ["business_partners", "npwp"],
  ["business_partners", "pph23_exempt"],
  ["purchase_receipts", "input_vat_amount"],
  ["purchase_receipts", "vat_recoverable"],
  ["purchase_receipts", "tax_invoice_number"],
  ["purchase_receipts", "tax_invoice_date"],
  ["supplier_payments", "pph23_object_key"],
  ["supplier_payments", "pph23_base"],
  ["supplier_payments", "pph23_amount"],
  ["expenses", "partner_id"],
  ["expenses", "pph23_object_key"],
  ["expenses", "pph23_base"],
  ["expenses", "pph23_amount"],
];

async function main() {
  const q = (sql: string) =>
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);

  console.log("== MIGRATION FILE ==");
  const sql = readFileSync(
    "prisma/migrations/20261205000000_add_tax_automation/migration.sql",
    "utf8",
  );
  console.log(`migration.sql: ${sql.split("\n").length} lines, ${sql.length} bytes`);
  console.log(
    `creates tables: ${NEW_TABLES.filter((t) => sql.includes(`"${t}"`)).length}/${NEW_TABLES.length}`,
  );
  console.log(
    `seeded tax_rules rows: ${(sql.match(/gen_random_uuid\(\)/g) ?? []).length}`,
  );

  console.log("== PENDING STATE (read-only) ==");
  try {
    const status = execSync("npx prisma migrate status", {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    console.log(status.trim().split("\n").slice(-8).join("\n"));
  } catch (e) {
    const out = (e as { stdout?: string; stderr?: string }).stdout ?? "";
    console.log(out.trim().split("\n").slice(-8).join("\n") || String(e));
  }

  const existing = await q(
    `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name = ANY($1)`,
  ).catch(() =>
    q(
      `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN (${NEW_TABLES.map((t) => `'${t}'`).join(",")})`,
    ),
  );
  console.log(`new tables already present: ${existing.length} (expected 0 before deploy)`);

  console.log("== NEW COLUMNS ALREADY PRESENT ==");
  for (const [table, column] of NEW_COLUMNS) {
    const rows = await q(
      `SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='${table}' AND column_name='${column}'`,
    );
    if (rows.length > 0) console.log(`  ${table}.${column} ALREADY EXISTS`);
  }
  console.log("  (silence = all new columns absent, as expected)");

  console.log("== BASELINES ==");
  const tables = [
    "companies", "users", "sales", "sale_items", "purchases", "purchase_receipts",
    "purchase_receipt_items", "products", "business_partners", "accounts",
    "account_mappings", "warehouses", "journal_entries", "journal_entry_lines",
    "stock_movements", "product_stocks", "stock_transfers",
    "stock_opname_sessions", "stock_opname_lines", "audit_logs", "expenses",
    "supplier_payments", "supplier_payment_allocations", "opening_balances",
    "opening_balance_lines", "financial_statement_account_mappings",
    "financial_statement_notes",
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

  console.log("== JOURNAL ACCOUNT MAPPINGS (expect 6) ==");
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
      `  taxRule.count()=${await prisma.taxRule.count()}, ` +
        `companyTaxProfile.count()=${await prisma.companyTaxProfile.count()}`,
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
