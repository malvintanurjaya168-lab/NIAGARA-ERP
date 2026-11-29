// Step 13.1D read-only verification: captures the production baseline before
// and after applying 20261206000000_add_sale_invoices, then verifies the
// deployed schema objects in detail. SELECT-only — never writes.
// Usage: npx tsx scripts/verify-13d-invoices.ts [pre|post]
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});
const mode = process.argv[2] ?? "pre";

async function main() {
  const q = (sql: string) =>
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);
  const one = async (sql: string) => (await q(sql))[0];

  console.log(`=== STEP 13.1D BASELINE (${mode.toUpperCase()}) ===`);

  // ---------- row counts ----------
  const counts: [string, string][] = [
    ["companies", "SELECT COUNT(*)::int c FROM companies"],
    ["users", "SELECT COUNT(*)::int c FROM users"],
    ["accounts", "SELECT COUNT(*)::int c FROM accounts"],
    ["account_mappings", "SELECT COUNT(*)::int c FROM account_mappings"],
    ["tax_account_mappings", "SELECT COUNT(*)::int c FROM tax_account_mappings"],
    ["fs_mappings", "SELECT COUNT(*)::int c FROM financial_statement_account_mappings"],
    ["journal_entries", "SELECT COUNT(*)::int c FROM journal_entries"],
    ["journal_entry_lines", "SELECT COUNT(*)::int c FROM journal_entry_lines"],
    ["sales", "SELECT COUNT(*)::int c FROM sales"],
    ["sale_items", "SELECT COUNT(*)::int c FROM sale_items"],
    ["products", "SELECT COUNT(*)::int c FROM products"],
    ["categories", "SELECT COUNT(*)::int c FROM categories"],
    ["warehouses", "SELECT COUNT(*)::int c FROM warehouses"],
    ["product_stocks", "SELECT COUNT(*)::int c FROM product_stocks"],
    ["stock_movements", "SELECT COUNT(*)::int c FROM stock_movements"],
    ["stock_transfers", "SELECT COUNT(*)::int c FROM stock_transfers"],
    ["stock_transfer_items", "SELECT COUNT(*)::int c FROM stock_transfer_items"],
    ["business_partners", "SELECT COUNT(*)::int c FROM business_partners"],
    ["product_units", "SELECT COUNT(*)::int c FROM product_units"],
    ["purchases", "SELECT COUNT(*)::int c FROM purchases"],
    ["purchase_items", "SELECT COUNT(*)::int c FROM purchase_items"],
    ["purchase_receipts", "SELECT COUNT(*)::int c FROM purchase_receipts"],
    ["purchase_receipt_items", "SELECT COUNT(*)::int c FROM purchase_receipt_items"],
    ["expenses", "SELECT COUNT(*)::int c FROM expenses"],
    ["supplier_payments", "SELECT COUNT(*)::int c FROM supplier_payments"],
    ["supplier_payment_allocations", "SELECT COUNT(*)::int c FROM supplier_payment_allocations"],
    ["payroll_runs", "SELECT COUNT(*)::int c FROM payroll_runs"],
    ["payroll_lines", "SELECT COUNT(*)::int c FROM payroll_lines"],
    ["tax_assessments", "SELECT COUNT(*)::int c FROM tax_assessments"],
    ["tax_settlements", "SELECT COUNT(*)::int c FROM tax_settlements"],
    ["tax_withholdings", "SELECT COUNT(*)::int c FROM tax_withholdings"],
    ["employee_tax_profiles", "SELECT COUNT(*)::int c FROM employee_tax_profiles"],
    ["company_tax_profiles", "SELECT COUNT(*)::int c FROM company_tax_profiles"],
    ["tax_rules", "SELECT COUNT(*)::int c FROM tax_rules"],
    ["audit_logs", "SELECT COUNT(*)::int c FROM audit_logs"],
    ["opening_balances", "SELECT COUNT(*)::int c FROM opening_balances"],
    ["opening_balance_lines", "SELECT COUNT(*)::int c FROM opening_balance_lines"],
    ["stock_opname_sessions", "SELECT COUNT(*)::int c FROM stock_opname_sessions"],
    ["stock_opname_lines", "SELECT COUNT(*)::int c FROM stock_opname_lines"],
  ];
  for (const [name, sql] of counts) {
    try {
      const rows = await q(sql);
      console.log(`count ${name}: ${rows[0].c}`);
    } catch (e) {
      console.log(`count ${name}: ERROR ${(e as Error).message.slice(0, 80)}`);
    }
  }

  // ---------- invoice objects (may not exist pre-deploy) ----------
  console.log("== INVOICE OBJECTS ==");
  for (const t of ["sale_invoices", "invoice_document_versions", "invoice_number_counters"]) {
    const r = await one(`SELECT to_regclass('public.${t}')::text AS reg`);
    console.log(`table ${t}: ${r.reg ?? "ABSENT"}`);
    if (r.reg) {
      const c = await one(`SELECT COUNT(*)::int c FROM ${t}`);
      console.log(`  rows: ${c.c}`);
    }
  }
  const custCols = await q(
    `SELECT column_name, is_nullable FROM information_schema.columns
     WHERE table_name='sales' AND column_name LIKE 'customer%' ORDER BY column_name`,
  );
  console.log(`sales customer columns: ${custCols.length ? JSON.stringify(custCols) : "none"}`);
  if (mode === "post" && custCols.length === 4) {
    const withCust = await one(
      `SELECT COUNT(*)::int c FROM sales WHERE customer_id IS NOT NULL`,
    );
    console.log(`sales with customer_id set: ${withCust.c}`);
  }

  // ---------- integrity ----------
  console.log("== INTEGRITY ==");
  const inv = await one(
    `SELECT COUNT(*)::int c FROM product_stocks ps
     JOIN products p ON p.id = ps.product_id AND p.company_id = ps.company_id
     WHERE ps.quantity <> p.stock_quantity`,
  );
  console.log(`stock mismatches: ${inv.c}`);
  const neg = await one(`SELECT COUNT(*)::int c FROM product_stocks WHERE quantity < 0`);
  console.log(`negative stock rows: ${neg.c}`);
  const method = await one(
    `SELECT costing_method, costing_activated_at FROM companies LIMIT 1`,
  );
  console.log(`costing: ${JSON.stringify(method)}`);

  // ---------- mappings & COA ----------
  console.log("== JOURNAL MAPPINGS (expect 6) ==");
  const jm = await q(`SELECT purpose, account_id FROM account_mappings ORDER BY purpose`);
  for (const j of jm) console.log(`  ${j.purpose} -> ${j.account_id}`);
  console.log(`  total: ${jm.length}`);

  console.log("== TAX MAPPINGS (expect 8) ==");
  const maps = await q(
    `SELECT m.purpose, a.code, a.name, a.type, a.is_active, a.is_postable,
            (SELECT COUNT(*)::int FROM accounts c WHERE c.parent_id = a.id) AS children
     FROM tax_account_mappings m JOIN accounts a ON a.id = m.account_id
     ORDER BY m.purpose`,
  );
  for (const m of maps)
    console.log(
      `  ${m.purpose} -> ${m.code} ${m.name} [${m.type}] active=${m.is_active} postable=${m.is_postable} children=${m.children}`,
    );
  console.log(`  total: ${maps.length}`);

  console.log("== TAX COA ACCOUNTS ==");
  const accs = await q(
    `SELECT code, name, type, is_active, is_postable FROM accounts
     WHERE code IN ('1.1.05','5.2.05','2.1.03') ORDER BY code`,
  );
  for (const a of accs)
    console.log(`  ${a.code} ${a.name} [${a.type}] active=${a.is_active} postable=${a.is_postable}`);

  console.log("== FS MAPPING ==");
  const fs = await q(
    `SELECT f.statement_line, a.code FROM financial_statement_account_mappings f
     JOIN accounts a ON a.id = f.account_id`,
  );
  for (const f of fs) console.log(`  ${f.statement_line} -> ${f.code}`);

  // ---------- post-deploy schema verification ----------
  if (mode === "post") {
    console.log("== DEPLOYED SCHEMA DETAIL ==");
    const tables = await q(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema='public' AND table_name IN
       ('sale_invoices','invoice_document_versions','invoice_number_counters')
       ORDER BY table_name`,
    );
    console.log(`tables present: ${tables.map((t) => t.table_name).join(", ")}`);

    const cols = await q(
      `SELECT table_name, column_name, data_type, is_nullable, column_default
       FROM information_schema.columns
       WHERE table_schema='public' AND table_name IN
       ('sale_invoices','invoice_document_versions','invoice_number_counters','sales')
       ORDER BY table_name, ordinal_position`,
    );
    for (const t of ["sale_invoices", "invoice_document_versions", "invoice_number_counters"]) {
      console.log(`-- ${t}`);
      for (const c of cols.filter((r) => r.table_name === t)) {
        console.log(
          `   ${c.column_name} ${c.data_type} null=${c.is_nullable} default=${c.column_default ?? "-"}`,
        );
      }
    }
    console.log("-- sales customer cols");
    for (const c of cols.filter(
      (r) => r.table_name === "sales" && String(r.column_name).startsWith("customer"),
    )) {
      console.log(`   ${c.column_name} ${c.data_type} null=${c.is_nullable}`);
    }

    const idx = await q(
      `SELECT tablename, indexname, indexdef FROM pg_indexes
       WHERE schemaname='public' AND tablename IN
       ('sale_invoices','invoice_document_versions','invoice_number_counters','sales')
       AND (tablename LIKE 'sale_invoice%' OR tablename LIKE 'invoice_%'
            OR indexname LIKE '%customer%')
       ORDER BY tablename, indexname`,
    );
    console.log("== INDEXES ==");
    for (const i of idx) console.log(`  ${i.tablename}.${i.indexname}`);

    const cons = await q(
      `SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def
       FROM pg_constraint
       WHERE connamespace='public'::regnamespace
         AND conrelid::regclass::text IN
         ('sale_invoices','invoice_document_versions','invoice_number_counters','sales')
         AND contype IN ('f','u','p')
       ORDER BY tbl, conname`,
    );
    console.log("== CONSTRAINTS ==");
    for (const c of cons) console.log(`  ${c.tbl} ${c.conname}: ${c.def}`);

    const enums = await q(
      `SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
       WHERE t.typname='AuditAction' AND enumlabel IN ('GENERATE','DOWNLOAD')
       ORDER BY enumlabel`,
    );
    console.log(`AuditAction GENERATE/DOWNLOAD: ${enums.map((e) => e.enumlabel).join(", ") || "MISSING"}`);
  }
}

main().finally(() => prisma.$disconnect());
