import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  adjustStockAction,
  createProductAction,
  updateProductAction,
} from "@/lib/actions/inventory";
import { requireActionUser } from "@/lib/auth-guards";
import {
  costBalanceRows,
  costConsumptionRows,
  costLayerRows,
  fakeInventoryPrisma,
  makeProduct,
  makeProductStock,
  makeProductUnit,
  makeWarehouse,
  productRows,
  productStockRows,
  productUnitRows,
  resetInventoryRows,
  stockMovementRows,
  warehouseRows,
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

const USER = {
  id: "user-1",
  companyId: "co-a",
  fullName: "Staf",
  email: "staff@a.test",
  role: "INVENTORY_STAFF",
  isActive: true,
};

const WH = "55555555-5555-4555-8555-555555555551";
const WH2 = "55555555-5555-4555-8555-555555555552";
const PROD = "44444444-4444-4444-8444-444444444444";
const UNIT_PAK = "66666666-6666-4666-8666-666666666661";

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function seed() {
  resetInventoryRows({
    userBranchAccesses: [
      { companyId: "co-a", userId: "user-1", branchId: "branch-pusat" },
    ],
    warehouses: [
      makeWarehouse({ id: WH, companyId: "co-a", code: "D", isDefault: true }),
      makeWarehouse({ id: WH2, companyId: "co-a", code: "W2" }),
      makeWarehouse({
        id: "66666666-6666-4666-8666-666666666666",
        companyId: "co-b",
        code: "DB",
        isDefault: true,
      }),
    ],
    products: [
      makeProduct({
        id: PROD,
        companyId: "co-a",
        sku: "SKU-1",
        stockQuantity: new Prisma.Decimal(14),
      }),
    ],
    productStocks: [
      makeProductStock({
        id: "ps-1",
        companyId: "co-a",
        productId: PROD,
        warehouseId: WH,
        quantity: new Prisma.Decimal(10),
      }),
      makeProductStock({
        id: "ps-2",
        companyId: "co-a",
        productId: PROD,
        warehouseId: WH2,
        quantity: new Prisma.Decimal(4),
      }),
    ],
    productUnits: [
      makeProductUnit({
        id: UNIT_PAK,
        companyId: "co-a",
        productId: PROD,
        unit: "pak",
        conversionFactor: new Prisma.Decimal(6),
      }),
    ],
  });
}

beforeEach(() => {
  seed();
  requireActionUserMock.mockReset();
  requireActionUserMock.mockResolvedValue(USER as never);
});

describe("adjustStockAction", () => {
  it("STOCK_IN increments the selected warehouse and total", async () => {
    const result = await adjustStockAction(
      undefined,
      fd({
        productId: PROD,
        warehouseId: WH2,
        movementType: "STOCK_IN",
        quantity: "3",
        reason: "Pembelian supplier",
      }),
    );
    expect(result.ok).toBe(true);
    expect(productStockRows.find((r) => r.id === "ps-2")?.quantity.toString()).toBe("7");
    expect(productRows[0]?.stockQuantity.toString()).toBe("17");
    const movement = stockMovementRows.at(-1);
    expect(movement?.warehouseId).toBe(WH2);
    expect(movement?.previousQuantity.toString()).toBe("4");
    expect(movement?.newQuantity.toString()).toBe("7");
  });

  it("STOCK_OUT decrements only the selected warehouse", async () => {
    const result = await adjustStockAction(
      undefined,
      fd({
        productId: PROD,
        warehouseId: WH2,
        movementType: "STOCK_OUT",
        quantity: "2",
        reason: "Barang rusak",
      }),
    );
    expect(result.ok).toBe(true);
    expect(productStockRows.find((r) => r.id === "ps-2")?.quantity.toString()).toBe("2");
    expect(productStockRows.find((r) => r.id === "ps-1")?.quantity.toString()).toBe("10");
    expect(productRows[0]?.stockQuantity.toString()).toBe("12");
  });

  it("ADJUSTMENT sets the warehouse balance and adjusts total by delta", async () => {
    const result = await adjustStockAction(
      undefined,
      fd({
        productId: PROD,
        warehouseId: WH,
        movementType: "ADJUSTMENT",
        quantity: "8",
        reason: "Stok opname",
      }),
    );
    expect(result.ok).toBe(true);
    expect(productStockRows.find((r) => r.id === "ps-1")?.quantity.toString()).toBe("8");
    expect(productRows[0]?.stockQuantity.toString()).toBe("12");
  });

  it("defaults to the company default warehouse when none selected", async () => {
    const result = await adjustStockAction(
      undefined,
      fd({
        productId: PROD,
        movementType: "STOCK_IN",
        quantity: "1",
        reason: "Stok masuk",
      }),
    );
    expect(result.ok).toBe(true);
    expect(productStockRows.find((r) => r.id === "ps-1")?.quantity.toString()).toBe("11");
    expect(stockMovementRows.at(-1)?.warehouseId).toBe(WH);
  });

  it("rejects insufficient warehouse stock for STOCK_OUT", async () => {
    const result = await adjustStockAction(
      undefined,
      fd({
        productId: PROD,
        warehouseId: WH2,
        movementType: "STOCK_OUT",
        quantity: "10",
        reason: "Terlalu banyak",
      }),
    );
    expect(result.ok).toBe(false);
    expect(productStockRows.find((r) => r.id === "ps-2")?.quantity.toString()).toBe("4");
    expect(productRows[0]?.stockQuantity.toString()).toBe("14");
    expect(stockMovementRows).toHaveLength(0);
  });

  it("rejects warehouses from another company", async () => {
    const result = await adjustStockAction(
      undefined,
      fd({
        productId: PROD,
        warehouseId: "66666666-6666-4666-8666-666666666666",
        movementType: "STOCK_IN",
        quantity: "1",
        reason: "Coba gudang lain",
      }),
    );
    expect(result.ok).toBe(false);
  });

  it("rejects inactive warehouses", async () => {
    warehouseRows.find((r) => r.id === WH2)!.isActive = false;
    const result = await adjustStockAction(
      undefined,
      fd({
        productId: PROD,
        warehouseId: WH2,
        movementType: "STOCK_IN",
        quantity: "1",
        reason: "Gudang nonaktif",
      }),
    );
    expect(result.ok).toBe(false);
  });

  it("converts alternate-unit input to base units", async () => {
    const result = await adjustStockAction(
      undefined,
      fd({
        productId: PROD,
        warehouseId: WH2,
        movementType: "STOCK_IN",
        quantity: "2",
        unitId: UNIT_PAK,
        reason: "Terima 2 pak",
      }),
    );
    expect(result.ok).toBe(true);
    // 2 pak x 6 = 12 base units added to WH2 (had 4).
    expect(productStockRows.find((r) => r.id === "ps-2")?.quantity.toString()).toBe("16");
    expect(productRows[0]?.stockQuantity.toString()).toBe("26");
    const movement = stockMovementRows.at(-1);
    expect(movement?.quantityDelta.toString()).toBe("12");
  });

  it("rejects alternate-unit input that exceeds base precision", async () => {
    productUnitRows.push(
      makeProductUnit({
        id: "66666666-6666-4666-8666-666666666662",
        companyId: "co-a",
        productId: PROD,
        unit: "ons",
        conversionFactor: new Prisma.Decimal("0.3333"),
      }),
    );
    const result = await adjustStockAction(
      undefined,
      fd({
        productId: PROD,
        warehouseId: WH2,
        movementType: "STOCK_IN",
        quantity: "1",
        unitId: "66666666-6666-4666-8666-666666666662",
        reason: "Presisi tidak cukup",
      }),
    );
    expect(result.ok).toBe(false);
    expect(productStockRows.find((r) => r.id === "ps-2")?.quantity.toString()).toBe("4");
  });

  it("rejects unknown unit ids", async () => {
    const result = await adjustStockAction(
      undefined,
      fd({
        productId: PROD,
        warehouseId: WH2,
        movementType: "STOCK_IN",
        quantity: "1",
        unitId: "99999999-9999-4999-8999-999999999999",
        reason: "Satuan tidak dikenal",
      }),
    );
    expect(result.ok).toBe(false);
  });
});

describe("createProductAction", () => {
  it("allocates opening stock to the default warehouse", async () => {
    const result = await createProductAction(
      undefined,
      fd({
        name: "Produk Baru",
        sku: "NEW-1",
        categoryId: "",
        unit: "pcs",
        purchasePrice: "1000",
        sellingPrice: "1500",
        minimumStock: "0",
        stockQuantity: "12",
        isActive: "on",
      }),
    );
    expect(result.ok).toBe(true);
    const created = productRows.find((row) => row.sku === "NEW-1");
    expect(created?.stockQuantity.toString()).toBe("12");
    const stock = productStockRows.find(
      (row) => row.productId === created?.id && row.warehouseId === WH,
    );
    expect(stock?.quantity.toString()).toBe("12");
    const movement = stockMovementRows.at(-1);
    expect(movement?.warehouseId).toBe(WH);
    expect(movement?.movementType).toBe("STOCK_IN");
  });

  it("creates tiered units from unitsJson", async () => {
    const result = await createProductAction(
      undefined,
      fd({
        name: "Air Mineral",
        sku: "AM-600",
        categoryId: "",
        unit: "botol",
        purchasePrice: "1000",
        sellingPrice: "1500",
        minimumStock: "0",
        stockQuantity: "0",
        isActive: "on",
        unitsJson: JSON.stringify([
          {
            unit: "pak",
            conversionFactor: 6,
            sellingPriceOverride: 8000,
            isActive: true,
            sortOrder: 0,
          },
          {
            unit: "karton",
            conversionFactor: 24,
            isActive: true,
            sortOrder: 1,
          },
        ]),
      }),
    );
    expect(result.ok).toBe(true);
    const created = productRows.find((row) => row.sku === "AM-600");
    const units = productUnitRows.filter((row) => row.productId === created?.id);
    expect(units).toHaveLength(2);
    expect(units.find((u) => u.unit === "pak")?.conversionFactor.toString()).toBe("6");
    expect(
      units.find((u) => u.unit === "pak")?.sellingPriceOverride?.toString(),
    ).toBe("8000");
    expect(units.find((u) => u.unit === "karton")?.sellingPriceOverride).toBeNull();
  });

  it("rejects a tiered unit equal to the base unit", async () => {
    const result = await createProductAction(
      undefined,
      fd({
        name: "Produk Satuan Ganda",
        sku: "DUP-1",
        categoryId: "",
        unit: "pcs",
        purchasePrice: "1000",
        sellingPrice: "1500",
        minimumStock: "0",
        stockQuantity: "0",
        isActive: "on",
        unitsJson: JSON.stringify([
          { unit: "PCS", conversionFactor: 2, isActive: true, sortOrder: 0 },
        ]),
      }),
    );
    expect(result.ok).toBe(false);
    expect(productRows.find((row) => row.sku === "DUP-1")).toBeUndefined();
  });

  it("rejects duplicate tiered unit labels case-insensitively", async () => {
    const result = await createProductAction(
      undefined,
      fd({
        name: "Produk Duplikat",
        sku: "DUP-2",
        categoryId: "",
        unit: "pcs",
        purchasePrice: "1000",
        sellingPrice: "1500",
        minimumStock: "0",
        stockQuantity: "0",
        isActive: "on",
        unitsJson: JSON.stringify([
          { unit: "Pak", conversionFactor: 6, isActive: true, sortOrder: 0 },
          { unit: "pak", conversionFactor: 12, isActive: true, sortOrder: 1 },
        ]),
      }),
    );
    expect(result.ok).toBe(false);
  });
});

describe("updateProductAction units", () => {
  function updateFd(overrides: Record<string, string> = {}): FormData {
    return fd({
      productId: PROD,
      name: "Produk Satu",
      sku: "SKU-1",
      categoryId: "",
      unit: "pcs",
      purchasePrice: "1000",
      sellingPrice: "1500",
      minimumStock: "0",
      isActive: "on",
      unitsJson: "[]",
      ...overrides,
    });
  }

  it("deactivates units removed from the payload", async () => {
    const result = await updateProductAction(undefined, updateFd());
    expect(result.ok).toBe(true);
    expect(productUnitRows.find((u) => u.id === UNIT_PAK)?.isActive).toBe(false);
  });

  it("keeps submitted units active and updates factors", async () => {
    const result = await updateProductAction(
      undefined,
      updateFd({
        unitsJson: JSON.stringify([
          {
            id: UNIT_PAK,
            unit: "pak",
            conversionFactor: 8,
            isActive: true,
            sortOrder: 0,
          },
        ]),
      }),
    );
    expect(result.ok).toBe(true);
    const unit = productUnitRows.find((u) => u.id === UNIT_PAK);
    expect(unit?.isActive).toBe(true);
    expect(unit?.conversionFactor.toString()).toBe("8");
  });

  it("blocks base-unit changes once stock or history exists", async () => {
    const result = await updateProductAction(
      undefined,
      updateFd({ unit: "botol" }),
    );
    expect(result.ok).toBe(false);
    expect(productRows[0]?.unit).toBe("pcs");
  });
});

describe("inventory costing integration", () => {
  const dec = (v: string | number) => new Prisma.Decimal(v);

  function activate(method: "FIFO" | "WEIGHTED_AVERAGE") {
    return fakeInventoryPrisma.company.updateMany({
      where: { costingActivatedAt: null },
      data: { costingMethod: method, costingActivatedAt: new Date() },
    });
  }

  function stockInFd(extra: Record<string, string> = {}) {
    return fd({
      productId: PROD,
      warehouseId: WH,
      movementType: "STOCK_IN",
      quantity: "5",
      reason: "Stok masuk",
      ...extra,
    });
  }

  it("requires an explicit unitCost for positive adjustments under FIFO", async () => {
    await activate("FIFO");
    const missing = await adjustStockAction(undefined, stockInFd());
    expect(missing.ok).toBe(false);

    const result = await adjustStockAction(
      undefined,
      stockInFd({ unitCost: "750" }),
    );
    expect(result.ok).toBe(true);
    const layer = costLayerRows.find((l) => l.sourceType === "STOCK_IN")!;
    expect(layer.quantityRemaining.toString()).toBe("5");
    expect(layer.unitCost.toString()).toBe("750");
    expect(layer.sourceId).toBe(stockMovementRows.at(-1)!.id);
  });

  it("consumes FIFO layers on negative adjustments", async () => {
    await activate("FIFO");
    costLayerRows.push({
      id: "cl-1",
      companyId: "co-a",
      productId: PROD,
      sourceType: "OPENING",
      sourceId: "init",
      quantityIn: dec(20),
      quantityRemaining: dec(20),
      unitCost: dec(500),
      receivedAt: new Date("2026-01-01T00:00:00Z"),
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });

    const result = await adjustStockAction(
      undefined,
      fd({
        productId: PROD,
        warehouseId: WH,
        movementType: "STOCK_OUT",
        quantity: "4",
        reason: "Barang rusak",
      }),
    );
    expect(result.ok).toBe(true);
    expect(
      costLayerRows.find((l) => l.id === "cl-1")?.quantityRemaining.toString(),
    ).toBe("16");
    expect(costConsumptionRows).toHaveLength(1);
    expect(costConsumptionRows[0].referenceType).toBe("MANUAL");
  });

  it("blends positive adjustments into the weighted average", async () => {
    await activate("WEIGHTED_AVERAGE");
    costBalanceRows.push({
      companyId: "co-a",
      productId: PROD,
      averageUnitCost: dec(1000),
      totalQuantity: dec(14),
      totalValue: dec(14000),
      updatedAt: new Date(),
    });

    const missing = await adjustStockAction(undefined, stockInFd());
    expect(missing.ok).toBe(false);

    const result = await adjustStockAction(
      undefined,
      stockInFd({ unitCost: "2000" }),
    );
    expect(result.ok).toBe(true);
    const balance = costBalanceRows[0];
    expect(balance.totalQuantity.toString()).toBe("19");
    expect(balance.totalValue.toString()).toBe("24000"); // 14000 + 5*2000
    expect(balance.averageUnitCost.toString()).toBe("1263.157895");
  });

  it("does not require unitCost under LAST_COST", async () => {
    const result = await adjustStockAction(undefined, stockInFd());
    expect(result.ok).toBe(true);
    expect(costLayerRows).toHaveLength(0);
    expect(costBalanceRows).toHaveLength(0);
  });

  it("creates an OPENING layer for product opening stock under FIFO", async () => {
    await activate("FIFO");
    const result = await createProductAction(
      undefined,
      fd({
        name: "Produk FIFO",
        sku: "FIFO-1",
        categoryId: "",
        unit: "pcs",
        purchasePrice: "1200",
        sellingPrice: "2000",
        minimumStock: "0",
        stockQuantity: "7",
        isActive: "on",
      }),
    );
    expect(result.ok).toBe(true);
    const created = productRows.find((row) => row.sku === "FIFO-1")!;
    const layer = costLayerRows.find((l) => l.productId === created.id)!;
    expect(layer.sourceType).toBe("OPENING");
    expect(layer.quantityRemaining.toString()).toBe("7");
    expect(layer.unitCost.toString()).toBe("1200");
  });

  it("creates a cost balance for product opening stock under WEIGHTED_AVERAGE", async () => {
    await activate("WEIGHTED_AVERAGE");
    const result = await createProductAction(
      undefined,
      fd({
        name: "Produk AVG",
        sku: "AVG-1",
        categoryId: "",
        unit: "pcs",
        purchasePrice: "800",
        sellingPrice: "1500",
        minimumStock: "0",
        stockQuantity: "4",
        isActive: "on",
      }),
    );
    expect(result.ok).toBe(true);
    const created = productRows.find((row) => row.sku === "AVG-1")!;
    const balance = costBalanceRows.find((b) => b.productId === created.id)!;
    expect(balance.totalQuantity.toString()).toBe("4");
    expect(balance.totalValue.toString()).toBe("3200");
    expect(balance.averageUnitCost.toString()).toBe("800");
  });
});
