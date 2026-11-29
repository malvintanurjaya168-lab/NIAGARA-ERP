import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

async function main() {
  const q = (sql: string) =>
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);

  const counts: [string, string][] = [
    ["accounts", "SELECT COUNT(*)::int c FROM accounts"],
    ["account_mappings", "SELECT COUNT(*)::int c FROM account_mappings"],
    ["tax_account_mappings", "SELECT COUNT(*)::int c FROM tax_account_mappings"],
    ["fs_mappings", "SELECT COUNT(*)::int c FROM financial_statement_account_mappings"],
    ["journal_entries", "SELECT COUNT(*)::int c FROM journal_entries"],
    ["journal_entry_lines", "SELECT COUNT(*)::int c FROM journal_entry_lines"],
    ["sales", "SELECT COUNT(*)::int c FROM sales"],
    ["purchases", "SELECT COUNT(*)::int c FROM purchases"],
    ["purchase_receipts", "SELECT COUNT(*)::int c FROM purchase_receipts"],
    ["payroll_runs", "SELECT COUNT(*)::int c FROM payroll_runs"],
    ["payroll_lines", "SELECT COUNT(*)::int c FROM payroll_lines"],
    ["tax_assessments", "SELECT COUNT(*)::int c FROM tax_assessments"],
    ["tax_settlements", "SELECT COUNT(*)::int c FROM tax_settlements"],
    ["tax_withholdings", "SELECT COUNT(*)::int c FROM tax_withholdings"],
    ["users", "SELECT COUNT(*)::int c FROM users"],
    ["employee_tax_profiles", "SELECT COUNT(*)::int c FROM employee_tax_profiles"],
    ["audit_logs", "SELECT COUNT(*)::int c FROM audit_logs"],
    ["stock_movements", "SELECT COUNT(*)::int c FROM stock_movements"],
    ["product_stocks", "SELECT COUNT(*)::int c FROM product_stocks"],
    ["tax_rules", "SELECT COUNT(*)::int c FROM tax_rules"],
    ["company_tax_profiles", "SELECT COUNT(*)::int c FROM company_tax_profiles"],
    ["expenses", "SELECT COUNT(*)::int c FROM expenses"],
    ["supplier_payments", "SELECT COUNT(*)::int c FROM supplier_payments"],
  ];
  for (const [name, sql] of counts) {
    const rows = await q(sql);
    console.log(`${name}: ${rows[0].c}`);
  }

  console.log("== INTEGRITY ==");
  const inv = await q(
    `SELECT COUNT(*)::int c FROM product_stocks ps
     JOIN products p ON p.id = ps.product_id AND p.company_id = ps.company_id
     WHERE ps.quantity <> p.stock_quantity`,
  );
  console.log(`stock mismatches: ${inv[0].c}`);
  const neg = await q(`SELECT COUNT(*)::int c FROM product_stocks WHERE quantity < 0`);
  console.log(`negative stock rows: ${neg[0].c}`);
  const method = await q(`SELECT costing_method, costing_activated_at FROM companies LIMIT 1`);
  console.log(`costing: ${JSON.stringify(method[0])}`);

  console.log("== TAX MAPPINGS ==");
  const maps = await q(
    `SELECT m.purpose, a.code, a.name, a.type, a.is_active, a.is_postable,
            (SELECT COUNT(*)::int FROM accounts c WHERE c.parent_id = a.id) AS children
     FROM tax_account_mappings m JOIN accounts a ON a.id = m.account_id
     ORDER BY m.purpose`,
  );
  for (const m of maps) console.log(`  ${m.purpose} -> ${m.code} ${m.name} [${m.type}] active=${m.is_active} postable=${m.is_postable} children=${m.children}`);

  console.log("== FS MAPPING FOR 5.2.05 ==");
  const fs = await q(
    `SELECT f.statement_line, a.code FROM financial_statement_account_mappings f
     JOIN accounts a ON a.id = f.account_id WHERE a.code = '5.2.05'`,
  );
  console.log(fs.length ? fs[0] : "none");

  console.log("== NEW ACCOUNTS ==");
  const accs = await q(
    `SELECT code, name, type, is_active, is_postable FROM accounts WHERE code IN ('1.1.05','5.2.05','2.1.03') ORDER BY code`,
  );
  for (const a of accs) console.log(`  ${a.code} ${a.name} [${a.type}] active=${a.is_active} postable=${a.is_postable}`);

  console.log("== JOURNAL MAPPINGS ==");
  const jm = await q(`SELECT purpose, account_id FROM account_mappings ORDER BY purpose`);
  for (const j of jm) console.log(`  ${j.purpose} -> ${j.account_id}`);
}

main().finally(() => prisma.$disconnect());
