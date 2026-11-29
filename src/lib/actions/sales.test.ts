import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { checkoutAction, voidSaleAction } from "@/lib/actions/sales";
import { requireActionUser } from "@/lib/auth-guards";
import {
  accountRows,
  companyTaxProfileRows,
  costBalanceRows,
  costConsumptionRows,
  costLayerRows,
  fakeInventoryPrisma,
  journalEntryLineRows,
  journalEntryRows,
  JOURNAL_TEST_ACCOUNTS,
  makeAccount,
  makeProduct,
  makeProductStock,
  makeProductUnit,
  makeWarehouse,
  productRows,
  productStockRows,
  makeJournalSeed,
  resetInventoryRows,
  saleRows,
  stockMovementRows,
  taxAccountMappingRows,
  taxRuleRowsFake,
  warehouseRows,
} from "@/test-utils/fake-inventory";
import type {
  FakeCostBalanceRow,
  FakeCostLayerRow,
} from "@/test-utils/fake-inventory";
import { makePartner, partnerRows } from "@/test-utils/fake-partners";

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

const CASHIER = {
  id: "11111111-1111-4111-8111-111111111111",
  companyId: "co-a",
  fullName: "Kasir",
  email: "kasir@a.test",
  role: "CASHIER",
  isActive: true,
};

const CLIENT_REQUEST_ID = "22222222-2222-4222-8222-222222222222";
const SALE_ID = "33333333-3333-4333-8333-333333333333";
const WH = "55555555-5555-4555-8555-555555555551";
const WH2 = "55555555-5555-4555-8555-555555555552";
const WH_B = "77777777-7777-4777-8777-777777777777";
const PROD = "44444444-4444-4444-8444-444444444444";
const UNIT_PAK = "66666666-6666-4666-8666-666666666661";

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function checkoutFd(overrides: Record<string, string> = {}): FormData {
  return fd({
    paymentMethod: "CASH",
    clientRequestId: CLIENT_REQUEST_ID,
    items: JSON.stringify([{ productId: PROD, quantity: 2 }]),
    ...overrides,
  });
}

function seed() {
  const journal = makeJournalSeed("co-a");
  resetInventoryRows({
    userBranchAccesses: [
      { companyId: "co-a", userId: "11111111-1111-4111-8111-111111111111", branchId: "branch-pusat" },
    ],
    accounts: journal.accounts,
    accountMappings: journal.accountMappings,
    warehouses: [
      makeWarehouse({ id: WH, companyId: "co-a", code: "D", isDefault: true }),
      makeWarehouse({ id: WH2, companyId: "co-a", code: "W2" }),
      makeWarehouse({
        id: WH_B,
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
        stockQuantity: new Prisma.Decimal(10),
        sellingPrice: new Prisma.Decimal(1500),
      }),
    ],
    productStocks: [
      makeProductStock({
        id: "ps-1",
        companyId: "co-a",
        productId: PROD,
        warehouseId: WH,
        quantity: new Prisma.Decimal(6),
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
  requireActionUserMock.mockResolvedValue(CASHIER as never);
});

describe("checkoutAction", () => {
  it("decrements default warehouse stock, records sale.warehouseId and movement", async () => {
    const result = await checkoutAction(checkoutFd());
    expect(result.ok).toBe(true);
    expect(productStockRows.find((r) => r.id === "ps-1")?.quantity.toString()).toBe("4");
    expect(productStockRows.find((r) => r.id === "ps-2")?.quantity.toString()).toBe("4");
    expect(productRows[0]?.stockQuantity.toString()).toBe("8");
    const sale = saleRows[0];
    expect(sale?.warehouseId).toBe(WH);
    expect(sale?.items).toHaveLength(1);
    const movement = stockMovementRows.at(-1);
    expect(movement?.warehouseId).toBe(WH);
    expect(movement?.movementType).toBe("SALE");
    expect(movement?.quantityDelta.toString()).toBe("-2");
  });

  it("rolls back when warehouse stock is insufficient even if total suffices", async () => {
    productStockRows.find((r) => r.id === "ps-1")!.quantity = new Prisma.Decimal(1);
    const result = await checkoutAction(
      checkoutFd({
        items: JSON.stringify([{ productId: PROD, quantity: 3 }]),
      }),
    );
    expect(result.ok).toBe(false);
    expect(saleRows).toHaveLength(0);
    expect(productStockRows.find((r) => r.id === "ps-1")?.quantity.toString()).toBe("1");
    expect(productStockRows.find((r) => r.id === "ps-2")?.quantity.toString()).toBe("4");
    expect(productRows[0]?.stockQuantity.toString()).toBe("10");
  });

  it("checks out from a non-default warehouse when warehouseId is given", async () => {
    const result = await checkoutAction(
      checkoutFd({ warehouseId: WH2 }),
    );
    expect(result.ok).toBe(true);
    expect(productStockRows.find((r) => r.id === "ps-2")?.quantity.toString()).toBe("2");
    expect(productStockRows.find((r) => r.id === "ps-1")?.quantity.toString()).toBe("6");
    expect(productRows[0]?.stockQuantity.toString()).toBe("8");
    expect(saleRows[0]?.warehouseId).toBe(WH2);
    expect(stockMovementRows.at(-1)?.warehouseId).toBe(WH2);
  });

  it("rejects a warehouse from another company", async () => {
    const result = await checkoutAction(
      checkoutFd({ warehouseId: WH_B }),
    );
    expect(result.ok).toBe(false);
    expect(saleRows).toHaveLength(0);
    expect(productRows[0]?.stockQuantity.toString()).toBe("10");
  });

  it("rejects an inactive warehouse", async () => {
    warehouseRows.find((row) => row.id === WH2)!.isActive = false;
    const result = await checkoutAction(
      checkoutFd({ warehouseId: WH2 }),
    );
    expect(result.ok).toBe(false);
    expect(saleRows).toHaveLength(0);
  });

  it("sells in an alternate unit and snapshots base quantity", async () => {
    const result = await checkoutAction(
      checkoutFd({
        items: JSON.stringify([{ productId: PROD, quantity: 1, unitId: UNIT_PAK }]),
      }),
    );
    expect(result.ok).toBe(true);
    // 1 pak = 6 pcs deducted from the default warehouse (had 6).
    expect(productStockRows.find((r) => r.id === "ps-1")?.quantity.toString()).toBe("0");
    expect(productRows[0]?.stockQuantity.toString()).toBe("4");
    const item = saleRows[0]?.items[0];
    expect(item?.quantity.toString()).toBe("1");
    expect(item?.baseQuantity?.toString()).toBe("6");
    expect(item?.conversionFactorSnapshot?.toString()).toBe("6");
    expect(item?.unitSnapshot).toBe("pak");
    const movement = stockMovementRows.at(-1);
    expect(movement?.quantityDelta.toString()).toBe("-6");
  });

  it("rejects alternate-unit sales exceeding base-unit stock", async () => {
    const result = await checkoutAction(
      checkoutFd({
        items: JSON.stringify([{ productId: PROD, quantity: 2, unitId: UNIT_PAK }]),
      }),
    );
    expect(result.ok).toBe(false);
    expect(saleRows).toHaveLength(0);
    expect(productRows[0]?.stockQuantity.toString()).toBe("10");
  });

  it("rejects unknown or inactive unit ids", async () => {
    const result = await checkoutAction(
      checkoutFd({
        items: JSON.stringify([
          { productId: PROD, quantity: 1, unitId: "99999999-9999-4999-8999-999999999999" },
        ]),
      }),
    );
    expect(result.ok).toBe(false);
    expect(saleRows).toHaveLength(0);
  });

  it("returns the recorded sale on clientRequestId retry", async () => {
    const first = await checkoutAction(checkoutFd());
    expect(first.ok).toBe(true);
    const second = await checkoutAction(checkoutFd());
    expect(second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(second.saleId).toBe(first.saleId);
      expect(second.alreadyRecorded).toBe(true);
    }
    expect(productRows[0]?.stockQuantity.toString()).toBe("8");
  });
});

describe("voidSaleAction", () => {
  function seedSale(overrides: Record<string, unknown> = {}) {
    saleRows.push({
      id: SALE_ID,
      companyId: "co-a",
      transactionNumber: "TRX-001",
      cashierId: CASHIER.id,
      paymentMethod: "CASH",
      status: "COMPLETED",
      totalAmount: new Prisma.Decimal(3000),
      clientRequestId: CLIENT_REQUEST_ID,
      warehouseId: WH2,
      voidedAt: null,
      voidedById: null,
      voidReason: null,
      items: [
        {
          productId: PROD,
          quantity: new Prisma.Decimal(1),
          baseQuantity: new Prisma.Decimal(6),
          conversionFactorSnapshot: new Prisma.Decimal(6),
          unitSnapshot: "pak",
        },
      ],
      createdAt: new Date("2026-01-02T00:00:00Z"),
      ...overrides,
    } as never);
  }

  function voidFd() {
    return fd({ saleId: SALE_ID, reason: "Salah input" });
  }

  it("restores base-unit stock to the original sale warehouse", async () => {
    seedSale();
    const result = await voidSaleAction(undefined, voidFd());
    expect(result.ok).toBe(true);
    // Sale was 1 pak (6 pcs base): void restores 6 base units, not 1.
    expect(productStockRows.find((r) => r.id === "ps-2")?.quantity.toString()).toBe("10");
    expect(productStockRows.find((r) => r.id === "ps-1")?.quantity.toString()).toBe("6");
    expect(productRows[0]?.stockQuantity.toString()).toBe("16");
    const movement = stockMovementRows.at(-1);
    expect(movement?.warehouseId).toBe(WH2);
    expect(movement?.movementType).toBe("SALE_VOID");
    expect(saleRows[0]?.status).toBe("VOIDED");
  });

  it("falls back to default warehouse for legacy sales without warehouseId", async () => {
    seedSale({ warehouseId: null });
    const result = await voidSaleAction(undefined, voidFd());
    expect(result.ok).toBe(true);
    expect(productStockRows.find((r) => r.id === "ps-1")?.quantity.toString()).toBe("12");
    expect(productStockRows.find((r) => r.id === "ps-2")?.quantity.toString()).toBe("4");
    expect(stockMovementRows.at(-1)?.warehouseId).toBe(WH);
  });

  it("rejects voiding an already voided sale", async () => {
    seedSale({ status: "VOIDED" });
    const result = await voidSaleAction(undefined, voidFd());
    expect(result.ok).toBe(false);
    expect(productStockRows.find((r) => r.id === "ps-2")?.quantity.toString()).toBe("4");
  });
});


describe("checkout costing", () => {
  const dec = (v: string | number) => new Prisma.Decimal(v);

  function activate(method: "FIFO" | "WEIGHTED_AVERAGE") {
    return fakeInventoryPrisma.company.updateMany({
      where: { costingActivatedAt: null },
      data: { costingMethod: method, costingActivatedAt: new Date() },
    });
  }

  function fifoLayers(): FakeCostLayerRow[] {
    return [
      {
        id: "cl-old",
        companyId: "co-a",
        productId: PROD,
        sourceType: "OPENING",
        sourceId: "init",
        quantityIn: dec(6),
        quantityRemaining: dec(6),
        unitCost: dec(1000),
        receivedAt: new Date("2026-01-01T00:00:00Z"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
      {
        id: "cl-new",
        companyId: "co-a",
        productId: PROD,
        sourceType: "PURCHASE_RECEIPT",
        sourceId: "r1",
        quantityIn: dec(4),
        quantityRemaining: dec(4),
        unitCost: dec(2000),
        receivedAt: new Date("2026-02-01T00:00:00Z"),
        createdAt: new Date("2026-02-01T00:00:00Z"),
      },
    ];
  }

  it("records exact costAmount consuming the oldest FIFO layer", async () => {
    await activate("FIFO");
    costLayerRows.push(...fifoLayers());

    const result = await checkoutAction(checkoutFd());
    expect(result.ok).toBe(true);

    // 2 base units @ 1000 from the oldest layer.
    const item = saleRows[0].items[0] as { costAmount?: Prisma.Decimal };
    expect(item.costAmount?.toString()).toBe("2000");
    expect(
      costLayerRows.find((l) => l.id === "cl-old")?.quantityRemaining.toString(),
    ).toBe("4");
    expect(
      costLayerRows.find((l) => l.id === "cl-new")?.quantityRemaining.toString(),
    ).toBe("4");
    expect(costConsumptionRows).toHaveLength(1);
    expect(costConsumptionRows[0].saleItemId).toBe(saleRows[0].items[0].id);
  });

  it("spans multiple FIFO layers for one sale line", async () => {
    await activate("FIFO");
    costLayerRows.push(...fifoLayers());
    // Sale draws from a single warehouse — give the default one enough stock.
    productStockRows.find((r) => r.id === "ps-1")!.quantity = dec(10);

    const result = await checkoutAction(
      checkoutFd({
        items: JSON.stringify([{ productId: PROD, quantity: 8 }]),
      }),
    );
    expect(result.ok).toBe(true);

    // 6x1000 + 2x2000 = 10000
    const item = saleRows[0].items[0] as { costAmount?: Prisma.Decimal };
    expect(item.costAmount?.toString()).toBe("10000");
    expect(costConsumptionRows).toHaveLength(2);
    expect(
      costLayerRows.find((l) => l.id === "cl-old")?.quantityRemaining.toString(),
    ).toBe("0");
    expect(
      costLayerRows.find((l) => l.id === "cl-new")?.quantityRemaining.toString(),
    ).toBe("2");
  });

  it("blocks checkout when FIFO layers cannot cover stock", async () => {
    await activate("FIFO");
    // Only 5 units of cost layers vs 10 units of physical stock.
    costLayerRows.push({
      ...fifoLayers()[0],
      quantityIn: dec(5),
      quantityRemaining: dec(5),
    });
    // Physical stock is sufficient; the cost layers are not.
    productStockRows.find((r) => r.id === "ps-1")!.quantity = dec(10);

    const result = await checkoutAction(
      checkoutFd({
        items: JSON.stringify([{ productId: PROD, quantity: 8 }]),
      }),
    );
    expect(result.ok).toBe(false);
    expect(saleRows).toHaveLength(0);
  });

  it("computes costAmount at the weighted average under WEIGHTED_AVERAGE", async () => {
    await activate("WEIGHTED_AVERAGE");
    costBalanceRows.push({
      companyId: "co-a",
      productId: PROD,
      averageUnitCost: dec(1500),
      totalQuantity: dec(10),
      totalValue: dec(15000),
      updatedAt: new Date(),
    } satisfies FakeCostBalanceRow);

    const result = await checkoutAction(checkoutFd());
    expect(result.ok).toBe(true);

    // 2 x 1500 = 3000
    const item = saleRows[0].items[0] as { costAmount?: Prisma.Decimal };
    expect(item.costAmount?.toString()).toBe("3000");
    const balance = costBalanceRows[0];
    expect(balance.totalQuantity.toString()).toBe("8");
    expect(balance.totalValue.toString()).toBe("12000");
    expect(balance.averageUnitCost.toString()).toBe("1500");
    expect(costConsumptionRows).toHaveLength(0);
  });
});

describe("voidSaleAction costing", () => {
  const dec = (v: string | number) => new Prisma.Decimal(v);

  function activate(method: "FIFO" | "WEIGHTED_AVERAGE") {
    return fakeInventoryPrisma.company.updateMany({
      where: { costingActivatedAt: null },
      data: { costingMethod: method, costingActivatedAt: new Date() },
    });
  }

  const SALE_ITEM_ID = "88888888-8888-4888-8888-888888888888";

  function seedCostedSale() {
    saleRows.push({
      id: SALE_ID,
      companyId: "co-a",
      transactionNumber: "TRX-001",
      cashierId: CASHIER.id,
      paymentMethod: "CASH",
      status: "COMPLETED",
      totalAmount: new Prisma.Decimal(3000),
      clientRequestId: CLIENT_REQUEST_ID,
      warehouseId: WH,
      voidedAt: null,
      voidedById: null,
      voidReason: null,
      items: [
        {
          id: SALE_ITEM_ID,
          productId: PROD,
          quantity: new Prisma.Decimal(2),
          baseQuantity: new Prisma.Decimal(2),
          conversionFactorSnapshot: new Prisma.Decimal(1),
          unitSnapshot: "pcs",
          purchaseCostSnapshot: new Prisma.Decimal(1000),
          costAmount: new Prisma.Decimal(2000),
        },
      ],
      createdAt: new Date("2026-01-02T00:00:00Z"),
    } as never);
  }

  it("restores exact FIFO layers via reversal records on void", async () => {
    await activate("FIFO");
    costLayerRows.push({
      id: "cl-1",
      companyId: "co-a",
      productId: PROD,
      sourceType: "OPENING",
      sourceId: "init",
      quantityIn: dec(10),
      quantityRemaining: dec(8), // 2 already consumed by the sale
      unitCost: dec(1000),
      receivedAt: new Date("2026-01-01T00:00:00Z"),
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
    costConsumptionRows.push({
      id: "cc-1",
      companyId: "co-a",
      productId: PROD,
      layerId: "cl-1",
      saleId: SALE_ID,
      saleItemId: SALE_ITEM_ID,
      referenceType: "SALE",
      referenceId: SALE_ID,
      quantity: dec(2),
      unitCost: dec(1000),
      costAmount: dec(2000),
      reversesConsumptionId: null,
      createdAt: new Date(),
    });
    seedCostedSale();

    const result = await voidSaleAction(
      undefined,
      fd({ saleId: SALE_ID, reason: "Salah input" }),
    );
    expect(result.ok).toBe(true);

    expect(
      costLayerRows.find((l) => l.id === "cl-1")?.quantityRemaining.toString(),
    ).toBe("10");
    const reversal = costConsumptionRows.find((c) => c.reversesConsumptionId);
    expect(reversal?.reversesConsumptionId).toBe("cc-1");
    // Reversal retains the original sale linkage exactly.
    expect(reversal?.saleId).toBe(SALE_ID);
    expect(reversal?.saleItemId).toBe(SALE_ITEM_ID);
    // Original consumption preserved.
    expect(costConsumptionRows.find((c) => c.id === "cc-1")).toBeDefined();
  });

  it("restores quantity and value into the weighted average on void", async () => {
    await activate("WEIGHTED_AVERAGE");
    costBalanceRows.push({
      companyId: "co-a",
      productId: PROD,
      averageUnitCost: dec(1500),
      totalQuantity: dec(8),
      totalValue: dec(12000),
      updatedAt: new Date(),
    });
    seedCostedSale();

    const result = await voidSaleAction(
      undefined,
      fd({ saleId: SALE_ID, reason: "Salah input" }),
    );
    expect(result.ok).toBe(true);

    const balance = costBalanceRows[0];
    expect(balance.totalQuantity.toString()).toBe("10");
    // Restored at recorded costAmount 2000 -> (12000+2000)/10 = 1400
    expect(balance.totalValue.toString()).toBe("14000");
    expect(balance.averageUnitCost.toString()).toBe("1400");
  });

  it("creates a SALE_VOID_RETURN layer for legacy sales under FIFO", async () => {
    await activate("FIFO");
    // Legacy sale: no costAmount, no consumption records.
    saleRows.push({
      id: SALE_ID,
      companyId: "co-a",
      transactionNumber: "TRX-LEGACY",
      cashierId: CASHIER.id,
      paymentMethod: "CASH",
      status: "COMPLETED",
      totalAmount: new Prisma.Decimal(3000),
      clientRequestId: CLIENT_REQUEST_ID,
      warehouseId: WH,
      voidedAt: null,
      voidedById: null,
      voidReason: null,
      items: [
        {
          id: SALE_ITEM_ID,
          productId: PROD,
          quantity: new Prisma.Decimal(2),
          baseQuantity: new Prisma.Decimal(2),
          conversionFactorSnapshot: new Prisma.Decimal(1),
          unitSnapshot: "pcs",
          purchaseCostSnapshot: new Prisma.Decimal(1500),
          costAmount: null,
        },
      ],
      createdAt: new Date("2026-01-02T00:00:00Z"),
    } as never);

    const result = await voidSaleAction(
      undefined,
      fd({ saleId: SALE_ID, reason: "Salah input" }),
    );
    expect(result.ok).toBe(true);

    const returnLayer = costLayerRows.find(
      (l) => l.sourceType === "SALE_VOID_RETURN",
    );
    expect(returnLayer?.quantityRemaining.toString()).toBe("2");
    expect(returnLayer?.unitCost.toString()).toBe("1500");
  });
});

describe("checkoutAction PPN output VAT", () => {
  const OUT_VAT = "88888888-0000-4000-8000-0000000000a1";

  function seedPkpVat() {
    accountRows.push(
      makeAccount({
        id: OUT_VAT,
        companyId: "co-a",
        name: "PPN Keluaran",
        type: "LIABILITY",
      }),
    );
    taxAccountMappingRows.push({
      id: "map-out-vat",
      companyId: "co-a",
      purpose: "OUTPUT_VAT",
      accountId: OUT_VAT,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    companyTaxProfileRows.push({
      id: "ctp-1",
      companyId: "co-a",
      pkpStatus: true,
      pkpEffectiveDate: null,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    taxRuleRowsFake.push({
      id: "rule-ppn-standard",
      ruleKey: "PPN_OUTPUT",
      version: "PMK-131-2024",
      taxType: "PPN",
      objectKey: "STANDARD",
      rate: new Prisma.Decimal("0.12"),
      dppMethod: "DPP_NILAI_LAIN",
      dppFactor: new Prisma.Decimal("0.9166666666666667"),
      formula: null,
      effectiveFrom: new Date("2025-01-01"),
      effectiveTo: null,
      legalBasis: "test",
      articleRef: null,
      sourceUrl: null,
      isActive: true,
      createdAt: new Date(),
    });
  }

  it("posts output VAT: Dr cash gross / Cr revenue net / Cr OUTPUT_VAT", async () => {
    seedPkpVat();
    const result = await checkoutAction(checkoutFd());
    expect(result.ok).toBe(true);

    const sale = saleRows[0];
    // 2 x 1500 = 3000 net; DPP Nilai Lain -> DPP 2750 x 12% = 330 VAT.
    expect(sale.outputVatTotal?.toString()).toBe("330");
    expect(sale.totalAmount.toString()).toBe("3330");

    const journal = journalEntryRows.find((j) => j.sourceType === "SALE");
    expect(journal).toBeDefined();
    const lines = journalEntryLineRows.filter(
      (l) => l.journalEntryId === journal!.id,
    );
    const byAccount = new Map(lines.map((l) => [l.accountId, l]));

    expect(byAccount.get(JOURNAL_TEST_ACCOUNTS.CASH)!.debit.toString()).toBe("3330");
    expect(byAccount.get(JOURNAL_TEST_ACCOUNTS.REVENUE)!.credit.toString()).toBe("3000");
    expect(byAccount.get(OUT_VAT)!.credit.toString()).toBe("330");
    expect(byAccount.get(OUT_VAT)!.debit.toString()).toBe("0");

    const totalDebit = lines.reduce((s, l) => s.add(l.debit), new Prisma.Decimal(0));
    const totalCredit = lines.reduce((s, l) => s.add(l.credit), new Prisma.Decimal(0));
    expect(totalDebit.toString()).toBe(totalCredit.toString());
  });

  it("posts no output VAT line for EXEMPT products under PKP", async () => {
    seedPkpVat();
    productRows[0].taxCategory = "EXEMPT";
    const result = await checkoutAction(checkoutFd());
    expect(result.ok).toBe(true);

    const sale = saleRows[0];
    expect(sale.outputVatTotal?.toString()).toBe("0");
    expect(sale.totalAmount.toString()).toBe("3000");

    const journal = journalEntryRows.find((j) => j.sourceType === "SALE");
    const lines = journalEntryLineRows.filter(
      (l) => l.journalEntryId === journal!.id,
    );
    expect(lines.find((l) => l.accountId === OUT_VAT)).toBeUndefined();
  });
});

describe("checkoutAction customer", () => {
  const CUSTOMER = "88888888-0000-4000-8000-0000000000c1";
  const SUPPLIER_ONLY = "88888888-0000-4000-8000-0000000000c2";
  const CUSTOMER_B = "88888888-0000-4000-8000-0000000000c3";

  function seedPartners() {
    partnerRows.push(
      makePartner({
        id: CUSTOMER,
        companyId: "co-a",
        name: "Toko Maju",
        partnerType: "CUSTOMER",
        address: "Jl. Mawar 5",
        npwp: "02.222.333.4-555.000",
      }),
      makePartner({
        id: SUPPLIER_ONLY,
        companyId: "co-a",
        name: "Pemasok Saja",
        partnerType: "SUPPLIER",
      }),
      makePartner({
        id: CUSTOMER_B,
        companyId: "co-b",
        name: "Pelanggan Co-B",
        partnerType: "CUSTOMER",
      }),
    );
  }

  it("snapshots customer fields onto the sale", async () => {
    seedPartners();
    const result = await checkoutAction(
      checkoutFd({ customerId: CUSTOMER }),
    );
    expect(result.ok).toBe(true);
    const sale = saleRows[0];
    expect(sale.customerId).toBe(CUSTOMER);
    expect(sale.customerNameSnapshot).toBe("Toko Maju");
    expect(sale.customerAddressSnapshot).toBe("Jl. Mawar 5");
    expect(sale.customerNpwpSnapshot).toBe("02.222.333.4-555.000");
  });

  it("keeps walk-in sale when no customer is selected", async () => {
    seedPartners();
    const result = await checkoutAction(checkoutFd());
    expect(result.ok).toBe(true);
    expect(saleRows[0].customerId ?? null).toBeNull();
    expect(saleRows[0].customerNameSnapshot ?? null).toBeNull();
  });

  it("rejects a supplier-only partner", async () => {
    seedPartners();
    const result = await checkoutAction(
      checkoutFd({ customerId: SUPPLIER_ONLY }),
    );
    expect(result.ok).toBe(false);
    expect(saleRows).toHaveLength(0);
  });

  it("rejects a customer from another company", async () => {
    seedPartners();
    const result = await checkoutAction(
      checkoutFd({ customerId: CUSTOMER_B }),
    );
    expect(result.ok).toBe(false);
    expect(saleRows).toHaveLength(0);
  });

  it("rejects an inactive customer", async () => {
    seedPartners();
    const inactive = partnerRows.find((r) => r.id === CUSTOMER)!;
    inactive.isActive = false;
    const result = await checkoutAction(
      checkoutFd({ customerId: CUSTOMER }),
    );
    expect(result.ok).toBe(false);
    expect(saleRows).toHaveLength(0);
  });

  it("keeps the sale snapshot unchanged when the partner is edited later", async () => {
    seedPartners();
    const result = await checkoutAction(
      checkoutFd({ customerId: CUSTOMER }),
    );
    expect(result.ok).toBe(true);
    // Partner renamed after checkout — historical sale fields must not move.
    const partner = partnerRows.find((r) => r.id === CUSTOMER)!;
    partner.name = "Toko Maju Jaya BARU";
    partner.npwp = "99.999.999.9-000.000";
    const sale = saleRows[0];
    expect(sale.customerNameSnapshot).toBe("Toko Maju");
    expect(sale.customerNpwpSnapshot).toBe("02.222.333.4-555.000");
  });
});
