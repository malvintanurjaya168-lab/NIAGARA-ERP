import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

async function main() {
  const q = (sql: string) => prisma.$queryRawUnsafe<Record<string, unknown>[]>(sql);

  console.log("== OBJECT CONFLICTS ==");
  for (const t of ["purchases", "purchase_items", "purchase_receipts", "purchase_receipt_items"]) {
    const rows = await q(`SELECT count(*)::int AS c FROM information_schema.tables WHERE table_schema='public' AND table_name='${t}'`);
    console.log(`table ${t}: ${rows[0].c}`);
  }
  const enumRows = await q(`SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid WHERE t.typname='PurchaseStatus'`);
  console.log("PurchaseStatus enum values:", enumRows.length);
  const mv = await q(`SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid WHERE t.typname='MovementType' AND enumlabel='PURCHASE_IN'`);
  console.log("MovementType.PURCHASE_IN exists:", mv.length);
  const idx = await q(`SELECT indexname FROM pg_indexes WHERE schemaname='public' AND indexname LIKE 'purchase%'`);
  console.log("existing purchase* indexes:", idx.length);

  console.log("== FK TARGETS ==");
  for (const [t, idx] of [
    ["business_partners", "business_partners_company_id_id_key"],
    ["warehouses", "warehouses_company_id_id_key"],
    ["products", "products_company_id_id_key"],
  ]) {
    const rows = await q(`SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='${t}' AND indexname='${idx}'`);
    console.log(`${t}:`, rows[0]?.indexdef ?? "MISSING");
  }

  console.log("== BASELINES ==");
  for (const t of ["companies","products","product_stocks","stock_movements","stock_transfers","stock_transfer_items","sales","sale_items","business_partners","product_units","warehouses","users"]) {
    const rows = await q(`SELECT count(*)::int AS c FROM "${t}"`);
    console.log(`${t}: ${rows[0].c}`);
  }

  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
