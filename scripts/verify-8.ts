import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

async function main() {
  const q = (sql: string) =>
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);

  console.log("== ENUMS ==");
  for (const e of ["ExpenseStatus", "SupplierPaymentStatus", "JournalSourceType"]) {
    const rows = await q(
      `SELECT enumlabel FROM pg_enum en JOIN pg_type t ON t.oid=en.enumtypid WHERE t.typname='${e}' ORDER BY en.enumsortorder`,
    );
    console.log(`${e}: ${rows.map((r) => r.enumlabel).join(", ")}`);
  }

  console.log("== TABLE COLUMNS ==");
  for (const t of ["expenses", "supplier_payments", "supplier_payment_allocations"]) {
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

  console.log("== INDEXES ==");
  const indexes = await q(
    `SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename IN ('expenses','supplier_payments','supplier_payment_allocations') ORDER BY tablename, indexname`,
  );
  for (const r of indexes) {
    console.log(`  ${r.tablename}.${r.indexname}`);
  }
  console.log(`  total: ${indexes.length} (expect 21 = 18 explicit + 3 pkey)`);

  console.log("== FOREIGN KEYS ==");
  const fks = await q(
    `SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE contype='f' AND conrelid::regclass::text IN ('expenses','supplier_payments','supplier_payment_allocations') ORDER BY tbl, conname`,
  );
  for (const r of fks) {
    console.log(`  ${r.tbl}: ${r.conname}`);
    console.log(`     ${r.def}`);
  }
  console.log(`  total: ${fks.length} (expect 13)`);

  console.log("== CHECK CONSTRAINTS ==");
  const checks = await q(
    `SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE contype='c' AND conrelid::regclass::text IN ('expenses','supplier_payments','supplier_payment_allocations') ORDER BY tbl, conname`,
  );
  for (const r of checks) {
    console.log(`  ${r.tbl}: ${r.conname}`);
    console.log(`     ${r.def}`);
  }
  console.log(`  total: ${checks.length} (expect 7)`);

  console.log("== NEW TABLE ROW COUNTS (expect 0) ==");
  for (const t of ["expenses", "supplier_payments", "supplier_payment_allocations"]) {
    const rows = await q(`SELECT count(*)::int AS c FROM "${t}"`);
    console.log(`  ${t}: ${rows[0].c}`);
  }

  console.log("== BASELINES ==");
  for (const t of [
    "companies", "users", "sales", "purchases", "purchase_receipts",
    "products", "business_partners", "accounts", "account_mappings",
    "warehouses", "journal_entries", "journal_entry_lines",
    "stock_movements", "product_stocks", "stock_transfers",
    "stock_opname_sessions", "stock_opname_lines", "audit_logs",
  ]) {
    try {
      const rows = await q(`SELECT count(*)::int AS c FROM "${t}"`);
      console.log(`  ${t}: ${rows[0].c}`);
    } catch (error) {
      console.log(`  ${t}: ERROR ${(error as Error).message}`);
    }
  }

  console.log("== STOCK INVARIANTS ==");
  const mismatches = await q(
    `SELECT count(*)::int AS c FROM products p WHERE p.stock_quantity <> COALESCE((SELECT sum(ps.quantity) FROM product_stocks ps WHERE ps.product_id=p.id AND ps.company_id=p.company_id),0)`,
  );
  const negatives = await q(
    `SELECT count(*)::int AS c FROM product_stocks WHERE quantity < 0`,
  );
  console.log(`  stock mismatches: ${mismatches[0].c} (expect 0)`);
  console.log(`  negative stock rows: ${negatives[0].c} (expect 0)`);

  console.log("== ACCOUNT MAPPINGS (expect 6) ==");
  const mappings = await q(
    `SELECT purpose, account_id FROM account_mappings ORDER BY purpose`,
  );
  for (const row of mappings) {
    console.log(`  ${row.purpose} -> ${row.account_id}`);
  }
  console.log(`  total: ${mappings.length}`);

  console.log("== AUDIT + OPname integrity ==");
  const trig = await q(
    `SELECT count(*)::int AS c FROM pg_trigger WHERE tgname IN ('audit_logs_no_update','audit_logs_no_delete','audit_logs_no_truncate')`,
  );
  console.log(`  audit triggers: ${trig[0].c} (expect 3)`);
  const partial = await q(
    `SELECT i.indisvalid, i.indisready, pg_get_expr(i.indpred, i.indrelid) AS pred FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE c.relname='stock_opname_sessions_active_warehouse_idx'`,
  );
  console.log(`  opname partial idx: valid=${partial[0]?.indisvalid} ready=${partial[0]?.indisready} pred=${partial[0]?.pred}`);

  console.log("== COSTING ==");
  const costing = await q(
    `SELECT costing_method, costing_activated_at FROM companies`,
  );
  for (const row of costing) {
    console.log(`  ${row.costing_method} (activated_at: ${row.costing_activated_at ?? "null"})`);
  }

  console.log("== PRISMA CLIENT ACCESS ==");
  const [e, p, a] = await Promise.all([
    prisma.expense.count(),
    prisma.supplierPayment.count(),
    prisma.supplierPaymentAllocation.count(),
  ]);
  console.log(`  expense.count()=${e}, supplierPayment.count()=${p}, allocation.count()=${a}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
