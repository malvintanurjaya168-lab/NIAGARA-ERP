import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

async function main() {
  const q = (sql: string) =>
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);

  console.log("== OBJECT CONFLICTS (all must be 0 before deploy) ==");
  for (const t of ["expenses", "supplier_payments", "supplier_payment_allocations"]) {
    const rows = await q(
      `SELECT count(*)::int AS c FROM information_schema.tables WHERE table_schema='public' AND table_name='${t}'`,
    );
    console.log(`table ${t}: ${rows[0].c}`);
  }
  for (const e of ["ExpenseStatus", "SupplierPaymentStatus"]) {
    const rows = await q(
      `SELECT count(*)::int AS c FROM pg_type WHERE typname='${e}'`,
    );
    console.log(`enum ${e}: ${rows[0].c}`);
  }
  const srcVals = await q(
    `SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid WHERE t.typname='JournalSourceType' ORDER BY e.enumsortorder`,
  );
  console.log(
    "JournalSourceType values:",
    srcVals.map((r) => r.enumlabel).join(", "),
  );
  for (const idx of [
    "expenses_company_id_expense_number_key",
    "expenses_company_id_client_request_id_key",
    "supplier_payments_company_id_payment_number_key",
    "supplier_payments_company_id_client_request_id_key",
    "supplier_payment_allocations_payment_id_receipt_id_key",
  ]) {
    const rows = await q(
      `SELECT count(*)::int AS c FROM pg_indexes WHERE schemaname='public' AND indexname='${idx}'`,
    );
    console.log(`index ${idx}: ${rows[0].c}`);
  }

  console.log("== DEPLOYED STATE (Steps 6-7 must remain) ==");
  for (const t of ["audit_logs", "stock_opname_sessions", "stock_opname_lines"]) {
    const rows = await q(
      `SELECT count(*)::int AS c FROM information_schema.tables WHERE table_schema='public' AND table_name='${t}'`,
    );
    console.log(`table ${t}: ${rows[0].c} (expect 1)`);
  }
  const trig = await q(
    `SELECT count(*)::int AS c FROM pg_trigger WHERE tgname IN ('audit_logs_no_update','audit_logs_no_delete','audit_logs_no_truncate')`,
  );
  console.log(`audit triggers: ${trig[0].c} (expect 3)`);

  console.log("== COMPOSITE FK TARGETS (must exist) ==");
  for (const [t, idx] of [
    ["accounts", "accounts_company_id_id_key"],
    ["business_partners", "business_partners_company_id_id_key"],
    ["purchase_receipts", "purchase_receipts_company_id_id_key"],
    ["users", "users_pkey"],
    ["companies", "companies_pkey"],
  ]) {
    const rows = await q(
      `SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='${t}' AND indexname='${idx}'`,
    );
    console.log(`${t}:`, rows[0]?.indexdef ?? "MISSING");
  }

  console.log("== BASELINES (read-only counts) ==");
  for (const t of [
    "companies",
    "users",
    "sales",
    "purchases",
    "purchase_receipts",
    "products",
    "business_partners",
    "accounts",
    "account_mappings",
    "warehouses",
    "journal_entries",
    "stock_movements",
    "product_stocks",
    "stock_transfers",
    "stock_opname_sessions",
    "audit_logs",
  ]) {
    try {
      const rows = await q(`SELECT count(*)::int AS c FROM "${t}"`);
      console.log(`${t}: ${rows[0].c}`);
    } catch (error) {
      console.log(`${t}: ERROR ${(error as Error).message}`);
    }
  }

  console.log("== ACCOUNT MAPPINGS (must remain exactly 6 approved rows) ==");
  const mappings = await q(
    `SELECT purpose, account_id FROM account_mappings ORDER BY purpose`,
  );
  for (const row of mappings) {
    console.log(`  ${row.purpose} -> ${row.account_id}`);
  }
  console.log(`  total: ${mappings.length}`);

  console.log("== COSTING (must remain LAST_COST) ==");
  const costing = await q(
    `SELECT costing_method, costing_activated_at FROM companies`,
  );
  for (const row of costing) {
    console.log(
      `  ${row.costing_method} (activated_at: ${row.costing_activated_at ?? "null"})`,
    );
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
