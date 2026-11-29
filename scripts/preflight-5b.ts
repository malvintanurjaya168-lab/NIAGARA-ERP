import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

async function main() {
  const q = (sql: string) =>
    prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);

  console.log("== OBJECT CONFLICTS (all must be 0) ==");
  for (const t of [
    "journal_entries",
    "journal_entry_lines",
    "account_mappings",
  ]) {
    const rows = await q(
      `SELECT count(*)::int AS c FROM information_schema.tables WHERE table_schema='public' AND table_name='${t}'`,
    );
    console.log(`table ${t}: ${rows[0].c}`);
  }
  for (const e of ["JournalSourceType", "JournalStatus", "JournalAccountPurpose"]) {
    const rows = await q(
      `SELECT count(*)::int AS c FROM pg_type WHERE typname='${e}'`,
    );
    console.log(`enum ${e}: ${rows[0].c}`);
  }

  console.log("== FK TARGETS (must exist) ==");
  for (const [t, idx] of [
    ["companies", "companies_pkey"],
    ["users", "users_pkey"],
    ["accounts", "accounts_company_id_id_key"],
  ]) {
    const rows = await q(
      `SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='${t}' AND indexname='${idx}'`,
    );
    console.log(`${t}:`, rows[0]?.indexdef ?? "MISSING");
  }

  console.log("== BASELINES (must match approved 4D values) ==");
  for (const t of [
    "companies",
    "products",
    "product_stocks",
    "stock_movements",
    "sales",
    "sale_items",
    "warehouses",
    "accounts",
  ]) {
    const rows = await q(
      `SELECT count(*)::int AS c FROM "${t}"`,
    );
    console.log(`${t}: ${rows[0].c}`);
  }

  console.log("== STOCK INVARIANT (must be 0) ==");
  const mismatches = await q(
    `SELECT count(*)::int AS c FROM (
       SELECT ps.product_id, ps.company_id, sum(ps.quantity) AS total
       FROM product_stocks ps
       GROUP BY ps.product_id, ps.company_id
     ) s
     JOIN products p ON p.id = s.product_id AND p.company_id = s.company_id
     WHERE s.total <> p.stock_quantity`,
  );
  console.log("stock mismatches:", mismatches.length === 0 ? 0 : mismatches[0].c);

  console.log("== NEGATIVE STOCK (must be 0) ==");
  const neg = await q(
    `SELECT
      (SELECT count(*)::int FROM product_stocks WHERE quantity < 0) +
      (SELECT count(*)::int FROM products WHERE stock_quantity < 0) AS c`,
  );
  console.log("negative rows:", neg[0].c);

  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
