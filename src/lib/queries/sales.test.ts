import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { getSaleDetail } from "@/lib/queries/sales";
import {
  makeProduct,
  makeWarehouse,
  resetInventoryRows,
} from "@/test-utils/fake-inventory";

vi.mock("@/lib/prisma", async () => {
  const { fakeInventoryPrisma } = await import("@/test-utils/fake-inventory");
  return { prisma: fakeInventoryPrisma };
});

const WH = "55555555-5555-4555-8555-555555555551";
const PROD = "44444444-4444-4444-8444-444444444444";
const SALE_ID = "33333333-3333-4333-8333-333333333333";
const CASHIER_ID = "11111111-1111-4111-8111-111111111111";

const VIEW_ALL = { userId: CASHIER_ID, viewAll: true };

function seed() {
  resetInventoryRows({
    warehouses: [makeWarehouse({ id: WH, companyId: "co-a", code: "D", isDefault: true })],
    products: [
      makeProduct({
        id: PROD,
        companyId: "co-a",
        sku: "SKU-1",
        unit: "botol",
        stockQuantity: new Prisma.Decimal(10),
      }),
    ],
    sales: [
      {
        id: SALE_ID,
        companyId: "co-a",
        transactionNumber: "TRX-1",
        cashierId: CASHIER_ID,
        paymentMethod: "CASH",
        status: "COMPLETED",
        totalAmount: new Prisma.Decimal(16000),
        clientRequestId: null,
        warehouseId: WH,
        voidedAt: null,
        voidedById: null,
        voidReason: null,
        items: [
          {
            productId: PROD,
            quantity: new Prisma.Decimal(2),
            baseQuantity: new Prisma.Decimal(12),
            conversionFactorSnapshot: new Prisma.Decimal(6),
            unitSnapshot: "pak",
            sellingPriceSnapshot: new Prisma.Decimal(8000),
            purchaseCostSnapshot: new Prisma.Decimal(1000),
            subtotal: new Prisma.Decimal(16000),
          },
        ],
        createdAt: new Date("2026-01-02T00:00:00Z"),
      },
    ],
  });
}

beforeEach(seed);

describe("getSaleDetail tiered units", () => {
  it("exposes the sold unit label, entered qty, and base-unit equivalent", async () => {
    const sale = await getSaleDetail("co-a", SALE_ID, VIEW_ALL);
    expect(sale).not.toBeNull();
    const item = sale!.items[0];
    expect(item.unit).toBe("pak");
    expect(item.quantity).toBe(2);
    expect(item.baseQuantity).toBe(12);
    expect(item.conversionFactorSnapshot).toBe(6);
    expect(item.baseUnit).toBe("botol");
  });
});
