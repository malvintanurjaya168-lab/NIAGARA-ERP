import { describe, expect, it, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  consumeCostOutbound,
  effectiveItemCOGS,
  getCostReconciliation,
  recordCostInbound,
  restoreSaleCost,
} from "@/lib/costing";
import {
  costBalanceRows,
  costConsumptionRows,
  costLayerRows,
  fakeInventoryPrisma,
  resetInventoryRows,
} from "@/test-utils/fake-inventory";
import type { FakeCostLayerRow } from "@/test-utils/fake-inventory";

const tx = fakeInventoryPrisma as unknown as Prisma.TransactionClient;
const CO = "co-a";
const PROD = "prod-1";
const dec = (v: string | number) => new Prisma.Decimal(v);

function layer(
  overrides: Partial<FakeCostLayerRow> & { id: string },
): FakeCostLayerRow {
  return {
    companyId: CO,
    productId: PROD,
    sourceType: "PURCHASE_RECEIPT",
    sourceId: overrides.id,
    quantityIn: dec(10),
    quantityRemaining: dec(10),
    unitCost: dec(1000),
    receivedAt: new Date("2026-01-01T00:00:00Z"),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

beforeEach(() => {
  resetInventoryRows();
});

describe("LAST_COST", () => {
  it("is a complete no-op for inbound and outbound", async () => {
    resetInventoryRows({ costingMethod: "LAST_COST" });
    await recordCostInbound(tx, {
      companyId: CO,
      productId: PROD,
      quantity: dec(5),
      unitCost: dec(500),
      sourceType: "PURCHASE_RECEIPT",
      sourceId: "src-1",
    });
    const cogs = await consumeCostOutbound(tx, {
      companyId: CO,
      productId: PROD,
      quantity: dec(2),
      referenceType: "SALE",
      referenceId: "sale-1",
    });
    expect(cogs).toBeNull();
    expect(costLayerRows).toHaveLength(0);
    expect(costConsumptionRows).toHaveLength(0);
    expect(costBalanceRows).toHaveLength(0);
  });
});

describe("WEIGHTED_AVERAGE", () => {
  beforeEach(() => resetInventoryRows({ costingMethod: "WEIGHTED_AVERAGE" }));

  it("blends inbound quantity and cost into the balance", async () => {
    await recordCostInbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(10), unitCost: dec(1000),
      sourceType: "OPENING", sourceId: "p1",
    });
    await recordCostInbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(10), unitCost: dec(2000),
      sourceType: "PURCHASE_RECEIPT", sourceId: "r1",
    });
    const balance = costBalanceRows[0];
    expect(balance.totalQuantity.toString()).toBe("20");
    expect(balance.totalValue.toString()).toBe("30000");
    expect(balance.averageUnitCost.toString()).toBe("1500");
  });

  it("computes outbound COGS at the current average without changing it", async () => {
    await recordCostInbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(10), unitCost: dec(1000),
      sourceType: "OPENING", sourceId: "p1",
    });
    await recordCostInbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(10), unitCost: dec(2000),
      sourceType: "PURCHASE_RECEIPT", sourceId: "r1",
    });
    const cogs = await consumeCostOutbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(4),
      referenceType: "SALE", referenceId: "s1",
    });
    expect(cogs?.toString()).toBe("6000"); // 4 × 1500
    const balance = costBalanceRows[0];
    expect(balance.totalQuantity.toString()).toBe("16");
    expect(balance.totalValue.toString()).toBe("24000");
    expect(balance.averageUnitCost.toString()).toBe("1500");
  });

  it("zeroes totalValue when quantity reaches zero", async () => {
    await recordCostInbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(5), unitCost: dec(800),
      sourceType: "OPENING", sourceId: "p1",
    });
    await consumeCostOutbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(5),
      referenceType: "STOCK_OUT", referenceId: "m1",
    });
    const balance = costBalanceRows[0];
    expect(balance.totalQuantity.toString()).toBe("0");
    expect(balance.totalValue.toString()).toBe("0");
  });

  it("rejects outbound exceeding the balance", async () => {
    await recordCostInbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(3), unitCost: dec(100),
      sourceType: "OPENING", sourceId: "p1",
    });
    await expect(
      consumeCostOutbound(tx, {
        companyId: CO, productId: PROD, quantity: dec(4),
        referenceType: "SALE", referenceId: "s1",
      }),
    ).rejects.toThrow();
  });

  it("restores voided sales at recorded costAmount and re-blends", async () => {
    await recordCostInbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(10), unitCost: dec(1000),
      sourceType: "OPENING", sourceId: "p1",
    });
    await consumeCostOutbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(4),
      referenceType: "SALE", referenceId: "s1", saleId: "s1", saleItemId: "si-1",
    });
    await restoreSaleCost(tx, {
      companyId: CO,
      saleId: "s1",
      items: [
        {
          id: "si-1",
          productId: PROD,
          baseQuantity: dec(4),
          purchaseCostSnapshot: dec(1000),
          costAmount: dec(4000),
        },
      ],
    });
    const balance = costBalanceRows[0];
    expect(balance.totalQuantity.toString()).toBe("10");
    expect(balance.totalValue.toString()).toBe("10000");
    expect(balance.averageUnitCost.toString()).toBe("1000");
  });
});

describe("FIFO", () => {
  beforeEach(() =>
    resetInventoryRows({
      costingMethod: "FIFO",
      costLayers: [
        layer({
          id: "l-old",
          quantityIn: dec(10),
          quantityRemaining: dec(10),
          unitCost: dec(1000),
          receivedAt: new Date("2026-01-01T00:00:00Z"),
        }),
        layer({
          id: "l-new",
          sourceId: "r2",
          quantityIn: dec(10),
          quantityRemaining: dec(10),
          unitCost: dec(2000),
          receivedAt: new Date("2026-02-01T00:00:00Z"),
        }),
      ],
    }),
  );

  it("consumes the oldest layer first with partial consumption", async () => {
    const cogs = await consumeCostOutbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(4),
      referenceType: "SALE", referenceId: "s1", saleId: "s1", saleItemId: "si-1",
    });
    expect(cogs?.toString()).toBe("4000");
    const oldLayer = costLayerRows.find((l) => l.id === "l-old")!;
    const newLayer = costLayerRows.find((l) => l.id === "l-new")!;
    expect(oldLayer.quantityRemaining.toString()).toBe("6");
    expect(newLayer.quantityRemaining.toString()).toBe("10");
    expect(costConsumptionRows).toHaveLength(1);
    expect(costConsumptionRows[0].layerId).toBe("l-old");
    expect(costConsumptionRows[0].saleItemId).toBe("si-1");
  });

  it("spans multiple layers for one outbound and sums exact COGS", async () => {
    const cogs = await consumeCostOutbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(15),
      referenceType: "SALE", referenceId: "s1", saleId: "s1", saleItemId: "si-1",
    });
    // 10×1000 + 5×2000 = 20000
    expect(cogs?.toString()).toBe("20000");
    expect(costConsumptionRows).toHaveLength(2);
    expect(costLayerRows.find((l) => l.id === "l-old")!.quantityRemaining.toString()).toBe("0");
    expect(costLayerRows.find((l) => l.id === "l-new")!.quantityRemaining.toString()).toBe("5");
  });

  it("rejects outbound when layers cannot cover the quantity", async () => {
    await expect(
      consumeCostOutbound(tx, {
        companyId: CO, productId: PROD, quantity: dec(21),
        referenceType: "SALE", referenceId: "s1",
      }),
    ).rejects.toThrow();
  });

  it("creates a new layer on inbound receipts", async () => {
    await recordCostInbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(5), unitCost: dec(3000),
      sourceType: "PURCHASE_RECEIPT", sourceId: "r3",
    });
    const created = costLayerRows.find((l) => l.sourceId === "r3")!;
    expect(created.quantityRemaining.toString()).toBe("5");
    expect(created.unitCost.toString()).toBe("3000");
  });

  it("restores exact layers on void via reversal records", async () => {
    await consumeCostOutbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(15),
      referenceType: "SALE", referenceId: "s1", saleId: "s1", saleItemId: "si-1",
    });
    await restoreSaleCost(tx, {
      companyId: CO,
      saleId: "s1",
      items: [
        {
          id: "si-1",
          productId: PROD,
          baseQuantity: dec(15),
          purchaseCostSnapshot: dec(1000),
          costAmount: dec(20000),
        },
      ],
    });
    expect(costLayerRows.find((l) => l.id === "l-old")!.quantityRemaining.toString()).toBe("10");
    expect(costLayerRows.find((l) => l.id === "l-new")!.quantityRemaining.toString()).toBe("10");
    const reversals = costConsumptionRows.filter((c) => c.reversesConsumptionId);
    expect(reversals).toHaveLength(2);
    // originals preserved
    expect(costConsumptionRows.filter((c) => !c.reversesConsumptionId)).toHaveLength(2);
  });

  it("does not double-restore on repeated void", async () => {
    await consumeCostOutbound(tx, {
      companyId: CO, productId: PROD, quantity: dec(4),
      referenceType: "SALE", referenceId: "s1", saleId: "s1", saleItemId: "si-1",
    });
    const items = [
      {
        id: "si-1",
        productId: PROD,
        baseQuantity: dec(4),
        purchaseCostSnapshot: dec(1000),
        costAmount: dec(4000),
      },
    ];
    await restoreSaleCost(tx, { companyId: CO, saleId: "s1", items });
    await restoreSaleCost(tx, { companyId: CO, saleId: "s1", items });
    expect(costLayerRows.find((l) => l.id === "l-old")!.quantityRemaining.toString()).toBe("10");
    expect(
      costConsumptionRows.filter((c) => c.reversesConsumptionId),
    ).toHaveLength(1);
  });

  it("creates SALE_VOID_RETURN layer for legacy sales without consumptions", async () => {
    await restoreSaleCost(tx, {
      companyId: CO,
      saleId: "s-legacy",
      items: [
        {
          id: "si-legacy",
          productId: PROD,
          baseQuantity: dec(3),
          purchaseCostSnapshot: dec(1500),
          costAmount: null,
        },
      ],
    });
    const returnLayer = costLayerRows.find(
      (l) => l.sourceType === "SALE_VOID_RETURN",
    )!;
    expect(returnLayer.quantityRemaining.toString()).toBe("3");
    expect(returnLayer.unitCost.toString()).toBe("1500");
  });
});

describe("effectiveItemCOGS", () => {
  it("prefers costAmount and falls back to snapshot math", () => {
    expect(
      effectiveItemCOGS({
        costAmount: dec(5000),
        purchaseCostSnapshot: dec(999),
        baseQuantity: dec(2),
      }).toString(),
    ).toBe("5000");
    expect(
      effectiveItemCOGS({
        costAmount: null,
        purchaseCostSnapshot: dec(1000),
        baseQuantity: dec(3),
      }).toString(),
    ).toBe("3000");
  });
});

describe("getCostReconciliation", () => {
  it("flags mismatches between stock and cost quantities", async () => {
    resetInventoryRows({
      costingMethod: "WEIGHTED_AVERAGE",
      products: [
        {
          id: PROD,
          companyId: CO,
          stockQuantity: dec(10),
        } as never,
      ],
      costBalances: [
        {
          companyId: CO,
          productId: PROD,
          averageUnitCost: dec(100),
          totalQuantity: dec(8),
          totalValue: dec(800),
          updatedAt: new Date(),
        },
      ],
    });
    const rows = await getCostReconciliation(tx, CO);
    expect(rows[0].mismatched).toBe(true);
  });
});
