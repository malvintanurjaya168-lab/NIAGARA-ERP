import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { initializeCostingAction } from "@/lib/actions/costing";
import { requireActionUser } from "@/lib/auth-guards";
import {
  costBalanceRows,
  costLayerRows,
  fakeInventoryPrisma,
  makeProduct,
  makeProductStock,
  makeWarehouse,
  productRows,
  resetInventoryRows,
} from "@/test-utils/fake-inventory";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/prisma", async () => {
  const { fakeInventoryPrisma } = await import("@/test-utils/fake-inventory");
  return { prisma: fakeInventoryPrisma };
});

vi.mock("@/lib/auth-guards", () => ({
  requireActionUser: vi.fn(),
  getCurrentUser: vi.fn(),
}));

const requireActionUserMock = vi.mocked(requireActionUser);

const OWNER = {
  id: "user-owner",
  companyId: "co-a",
  fullName: "Owner",
  email: "owner@a.test",
  role: "OWNER",
  isActive: true,
};

const MANAGER = { ...OWNER, id: "user-mgr", role: "MANAGER" };

const WH = "55555555-5555-4555-8555-555555555551";
const PROD_A = "44444444-4444-4444-8444-444444444444";
const PROD_B = "44444444-4444-4444-8444-444444444445";
const PROD_EMPTY = "44444444-4444-4444-8444-444444444446";

function fd(method: string): FormData {
  const data = new FormData();
  data.set("method", method);
  return data;
}

function seed() {
  resetInventoryRows({
    warehouses: [
      makeWarehouse({ id: WH, companyId: "co-a", code: "D", isDefault: true }),
    ],
    products: [
      makeProduct({
        id: PROD_A,
        companyId: "co-a",
        sku: "A",
        stockQuantity: new Prisma.Decimal(10),
        purchasePrice: new Prisma.Decimal(1000),
      }),
      makeProduct({
        id: PROD_B,
        companyId: "co-a",
        sku: "B",
        stockQuantity: new Prisma.Decimal(5),
        purchasePrice: new Prisma.Decimal(2000),
      }),
      makeProduct({
        id: PROD_EMPTY,
        companyId: "co-a",
        sku: "C",
        stockQuantity: new Prisma.Decimal(0),
        purchasePrice: new Prisma.Decimal(500),
      }),
    ],
    productStocks: [
      makeProductStock({
        id: "ps-a",
        companyId: "co-a",
        productId: PROD_A,
        warehouseId: WH,
        quantity: new Prisma.Decimal(10),
      }),
      makeProductStock({
        id: "ps-b",
        companyId: "co-a",
        productId: PROD_B,
        warehouseId: WH,
        quantity: new Prisma.Decimal(5),
      }),
    ],
  });
}

beforeEach(() => {
  seed();
  requireActionUserMock.mockReset();
  requireActionUserMock.mockResolvedValue(OWNER as never);
});

describe("initializeCostingAction", () => {
  it("rejects non-OWNER roles", async () => {
    requireActionUserMock.mockResolvedValue(MANAGER as never);
    const result = await initializeCostingAction(undefined, fd("FIFO"));
    expect(result.ok).toBe(false);
    expect(costLayerRows).toHaveLength(0);
  });

  it("rejects invalid methods", async () => {
    const result = await initializeCostingAction(undefined, fd("LAST_COST"));
    expect(result.ok).toBe(false);
    expect(costLayerRows).toHaveLength(0);
  });

  it("seeds one OPENING layer per stocked product under FIFO", async () => {
    const result = await initializeCostingAction(undefined, fd("FIFO"));
    expect(result.ok).toBe(true);

    expect(costLayerRows).toHaveLength(2); // PROD_EMPTY skipped
    const layerA = costLayerRows.find((l) => l.productId === PROD_A)!;
    expect(layerA.sourceType).toBe("OPENING");
    expect(layerA.sourceId).toBe(PROD_A);
    expect(layerA.quantityRemaining.toString()).toBe("10");
    expect(layerA.unitCost.toString()).toBe("1000");
    // Opening layers sort before all receipts.
    expect(layerA.receivedAt.getTime()).toBe(0);
    expect(costBalanceRows).toHaveLength(0);

    // Method is now locked.
    const company = await fakeInventoryPrisma.company.findUnique();
    expect(company?.costingMethod).toBe("FIFO");
    expect(company?.costingActivatedAt).toBeInstanceOf(Date);
  });

  it("seeds ProductCostBalance for every product under WEIGHTED_AVERAGE", async () => {
    const result = await initializeCostingAction(
      undefined,
      fd("WEIGHTED_AVERAGE"),
    );
    expect(result.ok).toBe(true);

    expect(costBalanceRows).toHaveLength(3);
    const balanceA = costBalanceRows.find((b) => b.productId === PROD_A)!;
    expect(balanceA.totalQuantity.toString()).toBe("10");
    expect(balanceA.totalValue.toString()).toBe("10000");
    expect(balanceA.averageUnitCost.toString()).toBe("1000");
    const balanceEmpty = costBalanceRows.find(
      (b) => b.productId === PROD_EMPTY,
    )!;
    expect(balanceEmpty.totalQuantity.toString()).toBe("0");
    expect(balanceEmpty.totalValue.toString()).toBe("0");
    expect(costLayerRows).toHaveLength(0);
  });

  it("locks the method — a second activation is rejected", async () => {
    await initializeCostingAction(undefined, fd("FIFO"));
    const second = await initializeCostingAction(undefined, fd("WEIGHTED_AVERAGE"));
    expect(second.ok).toBe(false);
    expect(costLayerRows).toHaveLength(2);
    expect(costBalanceRows).toHaveLength(0);
  });

  it("rejects activation when the stock invariant is violated", async () => {
    // Break the invariant: product stockQuantity no longer matches ProductStock.
    productRows.find((p) => p.id === PROD_A)!.stockQuantity = new Prisma.Decimal(99);

    const result = await initializeCostingAction(undefined, fd("FIFO"));
    expect(result.ok).toBe(false);
    expect(costLayerRows).toHaveLength(0);
    expect(costBalanceRows).toHaveLength(0);
    // Method must remain unlocked after the failed transaction.
    const company = await fakeInventoryPrisma.company.findUnique();
    expect(company?.costingMethod).toBe("LAST_COST");
  });
});
