import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

const q = (sql: string) => prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);
const one = async (sql: string) => (await q(sql))[0];

async function main() {
  console.log("== ENUMS ==");
  const ps = await q(`SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid WHERE t.typname='PurchaseStatus' ORDER BY e.enumsortorder`);
  console.log("PurchaseStatus:", ps.map((r) => r.enumlabel).join(", "));
  const mt = await one(`SELECT count(*)::int AS c FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid WHERE t.typname='MovementType' AND enumlabel='PURCHASE_IN'`);
  console.log("MovementType.PURCHASE_IN present:", mt.c === 1);

  console.log("== COLUMNS ==");
  for (const t of ["purchases", "purchase_items", "purchase_receipts", "purchase_receipt_items"]) {
    const rows = await q(`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='${t}' ORDER BY ordinal_position`);
    console.log(`-- ${t} (${rows.length} cols)`);
    for (const r of rows) console.log(`   ${r.column_name} ${r.data_type} null=${r.is_nullable} default=${r.column_default ?? "-"}`);
  }

  console.log("== INDEXES ==");
  const idx = await q(`SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename LIKE 'purchase%' ORDER BY tablename, indexname`);
  const uniq = idx.filter((r) => String(r.indexdef).includes("UNIQUE"));
  console.log(`total=${idx.length} unique=${uniq.length} nonunique=${idx.length - uniq.length}`);
  for (const r of idx) console.log(`   ${r.tablename}: ${r.indexname}`);

  console.log("== FOREIGN KEYS ==");
  const fks = await q(`SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE contype='f' AND conrelid::regclass::text LIKE 'purchase%' ORDER BY 1,2`);
  console.log(`total=${fks.length}`);
  for (const r of fks) console.log(`   ${r.tbl}: ${r.conname}\n      ${r.def}`);

  console.log("== CHECK CONSTRAINTS ==");
  const checks = await q(`SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE contype='c' AND conrelid::regclass::text LIKE 'purchase%' ORDER BY 1,2`);
  console.log(`total=${checks.length}`);
  for (const r of checks) console.log(`   ${r.tbl}: ${r.conname} :: ${r.def}`);

  console.log("== ROW COUNTS (new tables) ==");
  for (const t of ["purchases", "purchase_items", "purchase_receipts", "purchase_receipt_items"]) {
    const r = await one(`SELECT count(*)::int AS c FROM "${t}"`);
    console.log(`${t}: ${r.c}`);
  }

  console.log("== BASELINES ==");
  for (const t of ["companies","products","product_stocks","stock_movements","stock_transfers","stock_transfer_items","sales","sale_items","business_partners","product_units","warehouses","users"]) {
    const r = await one(`SELECT count(*)::int AS c FROM "${t}"`);
    console.log(`${t}: ${r.c}`);
  }

  console.log("== STOCK INVARIANT ==");
  const inv = await one(`SELECT count(*)::int AS mismatches FROM products p WHERE p.stock_quantity <> COALESCE((SELECT sum(ps.quantity) FROM product_stocks ps WHERE ps.product_id = p.id AND ps.company_id = p.company_id), 0)`);
  console.log("stock mismatches:", inv.mismatches);
  const neg = await one(`SELECT count(*)::int AS c FROM product_stocks WHERE quantity < 0`);
  console.log("negative product_stocks:", neg.c);

  await prisma.$disconnect();
}

main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
