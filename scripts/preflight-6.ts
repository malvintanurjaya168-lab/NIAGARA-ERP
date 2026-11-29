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
  for (const t of ["audit_logs"]) {
    const rows = await q(
      `SELECT count(*)::int AS c FROM information_schema.tables WHERE table_schema='public' AND table_name='${t}'`,
    );
    console.log(`table ${t}: ${rows[0].c}`);
  }
  for (const e of ["AuditAction"]) {
    const rows = await q(
      `SELECT count(*)::int AS c FROM pg_type WHERE typname='${e}'`,
    );
    console.log(`enum ${e}: ${rows[0].c}`);
  }
  for (const fn of ["prevent_audit_log_mutation"]) {
    const rows = await q(
      `SELECT count(*)::int AS c FROM pg_proc WHERE proname='${fn}'`,
    );
    console.log(`function ${fn}: ${rows[0].c}`);
  }

  console.log("== FK TARGETS (must exist) ==");
  for (const [t, idx] of [
    ["companies", "companies_pkey"],
    ["users", "users_pkey"],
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
    "products",
    "business_partners",
    "accounts",
    "account_mappings",
    "warehouses",
    "journal_entries",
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
