import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { getStockCard } from "@/lib/queries/stock-card";
import { makeTestUser } from "@/test-utils/test-user";

/**
 * Focused stub for getStockCard: implements only the delegate methods the
 * query uses, over in-memory movement rows.
 */

const { stub, movements } = vi.hoisted(() => {
  interface Row {
    id: string;
    companyId: string;
    productId: string;
    movementType: string;
    quantityDelta: unknown;
    reason: string;
    referenceType: string | null;
    referenceId: string | null;
    warehouseId: string | null;
    createdAt: Date;
    createdByName: string;
    warehouseName: string | null;
  }

  const movements: Row[] = [];

  function matchesWhere(
    row: Row,
    where: Record<string, unknown> | undefined,
  ): boolean {
    if (!where) return true;
    for (const [key, cond] of Object.entries(where)) {
      if (key === "OR" && Array.isArray(cond)) {
        if (!cond.some((sub) => matchesWhere(row, sub as Record<string, unknown>)))
          return false;
        continue;
      }
      if (key === "createdAt" && cond && typeof cond === "object") {
        const c = cond as Record<string, Date>;
        if (c.gte && row.createdAt < c.gte) return false;
        if (c.lt && row.createdAt >= c.lt) return false;
        if (c.lte && row.createdAt > c.lte) return false;
        continue;
      }
      const value = row[key as keyof Row];
      if (cond !== null && typeof cond === "object") {
        const c = cond as Record<string, unknown>;
        if ("in" in c && Array.isArray(c.in) && !c.in.includes(value))
          return false;
        continue;
      }
      if (value !== cond) return false;
    }
    return true;
  }

  function toRow(m: Row) {
    return {
      id: m.id,
      movementType: m.movementType,
      quantityDelta: m.quantityDelta,
      reason: m.reason,
      referenceType: m.referenceType,
      referenceId: m.referenceId,
      warehouseId: m.warehouseId,
      createdAt: m.createdAt,
      createdBy: { fullName: m.createdByName },
      warehouse: m.warehouseName ? { name: m.warehouseName } : null,
    };
  }

  const branches = [
    {
      id: "br-1",
      companyId: "co-a",
      code: "PUSAT",
      name: "Pusat",
      status: "ACTIVE",
      address: null,
      timezone: "Asia/Jakarta",
    },
  ];
  const warehouses = [
    { id: "wh-1", companyId: "co-a", branchId: "br-1" },
    { id: "wh-2", companyId: "co-a", branchId: "br-1" },
  ];
  const matchSimple = (
    row: Record<string, unknown>,
    where: Record<string, unknown> | undefined,
  ) => {
    if (!where) return true;
    return Object.entries(where).every(([key, cond]) => {
      const value = row[key];
      if (cond !== null && typeof cond === "object") {
        const c = cond as Record<string, unknown>;
        if ("in" in c && Array.isArray(c.in)) return c.in.includes(value);
        if ("equals" in c) return value === c.equals;
        return true;
      }
      return value === cond;
    });
  };

  return {
    movements,
    stub: {
      branch: {
        findMany: async (args?: { where?: Record<string, unknown> }) =>
          branches.filter((row) => matchSimple(row, args?.where)),
        findFirst: async (args?: { where?: Record<string, unknown> }) =>
          branches.find((row) => matchSimple(row, args?.where)) ?? null,
      },
      userBranchAccess: {
        findMany: async () => [],
        findFirst: async () => null,
      },
      warehouse: {
        findMany: async (args?: { where?: Record<string, unknown> }) =>
          warehouses.filter((row) => matchSimple(row, args?.where)),
        findFirst: async (args?: { where?: Record<string, unknown> }) =>
          warehouses.find((row) => matchSimple(row, args?.where)) ?? null,
      },
      product: {
        findFirst: async () => ({
          id: "prod-1",
          sku: "SKU-1",
          name: "Produk Uji",
          unit: "pcs",
        }),
      },
      stockMovement: {
        aggregate: async (args: { where?: Record<string, unknown> }) => {
          const sum = movements
            .filter((row) => matchesWhere(row, args.where))
            .reduce((acc, row) => acc + Number(row.quantityDelta), 0);
          // Number()-compatible stand-in for Prisma.Decimal.
          return { _sum: { quantityDelta: String(sum) } };
        },
        findMany: async (args: {
          where?: Record<string, unknown>;
          orderBy?: unknown;
        }) =>
          movements
            .filter((row) => matchesWhere(row, args.where))
            .sort(
              (a, b) =>
                a.createdAt.getTime() - b.createdAt.getTime() ||
                a.id.localeCompare(b.id),
            )
            .map(toRow),
        count: async (args: { where?: Record<string, unknown> }) =>
          movements.filter((row) => matchesWhere(row, args.where)).length,
      },
    },
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: stub }));

const CO = "co-a";
const USER = makeTestUser();
const PROD = "prod-1";
const WH = "wh-1";

function move(
  id: string,
  daysAgo: number,
  delta: number,
  overrides: Record<string, unknown> = {},
) {
  movements.push({
    id,
    companyId: CO,
    productId: PROD,
    movementType: "STOCK_IN",
    quantityDelta: new Prisma.Decimal(delta),
    reason: `Mutasi ${id}`,
    referenceType: "TEST",
    referenceId: `REF-${id}`,
    warehouseId: WH,
    createdAt: new Date(Date.now() - daysAgo * 86_400_000),
    createdByName: "User Uji",
    warehouseName: "Gudang A",
    ...overrides,
  });
}

function reset() {
  movements.length = 0;
}

describe("getStockCard", () => {
  it("computes opening balance and running balances across pagination", async () => {
    reset();
    // 12 movements before "from" → opening = 12; 3 in period.
    for (let i = 0; i < 12; i += 1) move(`old-${i}`, 30 - i, 1);
    move("m1", 5, 5, { movementType: "PURCHASE_IN" });
    move("m2", 4, -2, { movementType: "SALE" });
    move("m3", 3, 3, { movementType: "ADJUSTMENT" });

    const from = new Date(Date.now() - 7 * 86_400_000);
    const card = await getStockCard({
      companyId: CO,
        user: USER,
      productId: PROD,
      from,
      page: 1,
    });

    expect(card).not.toBeNull();
    expect(card!.openingBalance).toBe(12);
    expect(card!.total).toBe(3);
    // Newest-first within the page: m3, m2, m1.
    expect(card!.items.map((i) => i.id)).toEqual(["m3", "m2", "m1"]);
    expect(card!.items[0].runningBalance).toBe(18); // 12+5-2+3
    expect(card!.items[1].runningBalance).toBe(15);
    expect(card!.items[2].runningBalance).toBe(17);
    expect(card!.closingBalance).toBe(18);
  });

  it("keeps running balances correct on later pages", async () => {
    reset();
    for (let i = 0; i < 15; i += 1) {
      move(`p-${String(i).padStart(2, "0")}`, 20 - i, i % 2 === 0 ? 1 : -1);
    }
    const card = await getStockCard({
      companyId: CO,
        user: USER,
      productId: PROD,
      page: 2,
    });
    expect(card!.page).toBe(2);
    expect(card!.items.length).toBe(5);
    // Page 2 holds the newest 5 rows reversed; its last (oldest) row is the
    // 11th oldest movement overall — running balance = sum of deltas 0..10.
    const deltas = movements
      .slice()
      .sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() ||
          a.id.localeCompare(b.id),
      )
      .map((m) => Number(m.quantityDelta));
    let expected = 0;
    for (let i = 0; i <= 10; i += 1) expected += deltas[i];
    expect(card!.items[card!.items.length - 1].runningBalance).toBe(expected);
  });

  it("filters by movement type without corrupting balances", async () => {
    reset();
    move("a1", 5, 10, { movementType: "PURCHASE_IN" });
    move("a2", 4, -4, { movementType: "SALE" });
    move("a3", 3, 2, { movementType: "SALE_VOID" });

    const card = await getStockCard({
      companyId: CO,
        user: USER,
      productId: PROD,
      type: "SALE",
      page: 1,
    });
    expect(card!.total).toBe(1);
    expect(card!.items[0].id).toBe("a2");
    // Running balance still reflects the true ledger position (10-4=6).
    expect(card!.items[0].runningBalance).toBe(6);
    expect(card!.closingBalance).toBe(8);
  });

  it("scopes by warehouse and reports unassigned movements", async () => {
    reset();
    move("w1", 5, 5, { warehouseId: WH, warehouseName: "Gudang A" });
    move("w2", 4, 3, { warehouseId: "wh-2", warehouseName: "Gudang B" });
    move("w3", 3, 7, { warehouseId: null, warehouseName: null });

    const all = await getStockCard({
      companyId: CO,
      user: USER,
      productId: PROD,
    });
    expect(all!.total).toBe(3);
    expect(all!.hasUnassignedWarehouseMovements).toBe(true);

    const scoped = await getStockCard({
      companyId: CO,
        user: USER,
      productId: PROD,
      warehouseId: WH,
    });
    expect(scoped!.total).toBe(1);
    expect(scoped!.items[0].runningBalance).toBe(5);
    expect(scoped!.hasUnassignedWarehouseMovements).toBe(false);
  });

  it("searches reference and reason", async () => {
    reset();
    move("s1", 5, 1, { reason: "Penjualan TRX-001", referenceId: "TRX-001" });
    move("s2", 4, 1, { reason: "Lainnya", referenceId: "TRX-999" });
    const card = await getStockCard({
      companyId: CO,
        user: USER,
      productId: PROD,
      q: "trx-001",
    });
    expect(card!.total).toBe(1);
    expect(card!.items[0].id).toBe("s1");
  });
});
