import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  cancelPurchaseAction,
  createPurchaseAction,
  receivePurchaseAction,
  submitPurchaseAction,
  updatePurchaseAction,
} from "@/lib/actions/purchases";
import { requireActionUser } from "@/lib/auth-guards";
import {
  accountRows,
  companyTaxProfileRows,
  costBalanceRows,
  costLayerRows,
  fakeInventoryPrisma,
  journalEntryLineRows,
  journalEntryRows,
  JOURNAL_TEST_ACCOUNTS,
  makeAccount,
  makeJournalSeed,
  makeProduct,
  makeProductStock,
  makeProductUnit,
  makeWarehouse,
  productRows,
  productStockRows,
  purchaseItemRows,
  purchaseReceiptItemRows,
  purchaseReceiptRows,
  purchaseRows,
  resetInventoryRows,
  stockMovementRows,
  taxAccountMappingRows,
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

const USER = {
  id: "user-1",
  companyId: "co-a",
  fullName: "Staf",
  email: "staff@a.test",
  role: "INVENTORY_STAFF",
  isActive: true,
};

const WH = "55555555-5555-4555-8555-555555555551";
const PROD = "44444444-4444-4444-8444-444444444444";
const PROD2 = "44444444-4444-4444-8444-444444444445";
const SUPPLIER = "77777777-7777-4777-8777-777777777771";
const UNIT_KARTON = "66666666-6666-4666-8666-666666666661";

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function itemsJson(items: Record<string, unknown>[]): string {
  return JSON.stringify(items);
}

function seed() {
  const journal = makeJournalSeed("co-a");
  resetInventoryRows({
    userBranchAccesses: [
      { companyId: "co-a", userId: "user-1", branchId: "branch-pusat" },
    ],
    accounts: journal.accounts,
    accountMappings: journal.accountMappings,
    warehouses: [
      makeWarehouse({ id: WH, companyId: "co-a", code: "D", isDefault: true }),
      makeWarehouse({
        id: "55555555-5555-4555-8555-555555555552",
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
        purchasePrice: new Prisma.Decimal(10000),
        stockQuantity: new Prisma.Decimal(0),
      }),
      makeProduct({
        id: PROD2,
        companyId: "co-a",
        sku: "SKU-2",
        stockQuantity: new Prisma.Decimal(0),
      }),
    ],
    productStocks: [
      makeProductStock({
        id: "ps-1",
        companyId: "co-a",
        productId: PROD,
        warehouseId: WH,
        quantity: new Prisma.Decimal(0),
      }),
      makeProductStock({
        id: "ps-2",
        companyId: "co-a",
        productId: PROD2,
        warehouseId: WH,
        quantity: new Prisma.Decimal(0),
      }),
    ],
    productUnits: [
      makeProductUnit({
        id: UNIT_KARTON,
        companyId: "co-a",
        productId: PROD,
        unit: "karton",
        conversionFactor: new Prisma.Decimal(10),
      }),
    ],
  });
  partnerRows.push(
    makePartner({
      id: SUPPLIER,
      companyId: "co-a",
      name: "Supplier A",
      partnerType: "SUPPLIER",
    }),
    makePartner({
      id: "77777777-7777-4777-8777-777777777772",
      companyId: "co-a",
      name: "Pelanggan B",
      partnerType: "CUSTOMER",
    }),
    makePartner({
      id: "77777777-7777-4777-8777-777777777773",
      companyId: "co-a",
      name: "Supplier Nonaktif",
      partnerType: "SUPPLIER",
      isActive: false,
    }),
  );
}

beforeEach(() => {
  seed();
  requireActionUserMock.mockReset();
  requireActionUserMock.mockResolvedValue(USER as never);
});

function createForm(overrides: Record<string, string> = {}): FormData {
  return fd({
    supplierId: SUPPLIER,
    warehouseId: WH,
    note: "",
    expectedAt: "",
    items: itemsJson([
      { productId: PROD, quantity: 2, unitId: UNIT_KARTON, purchasePrice: 100000 },
    ]),
    ...overrides,
  });
}

async function createOrderedPurchase() {
  const created = await createPurchaseAction(undefined, createForm());
  expect(created.ok).toBe(true);
  const purchaseId = created.ok ? created.id! : "";
  const submitted = await submitPurchaseAction(
    undefined,
    fd({ purchaseId }),
  );
  expect(submitted.ok).toBe(true);
  return purchaseId;
}

describe("createPurchaseAction", () => {
  it("creates a DRAFT with unit conversion and price snapshots", async () => {
    const result = await createPurchaseAction(undefined, createForm());
    expect(result.ok).toBe(true);

    const purchase = purchaseRows[0];
    expect(purchase.status).toBe("DRAFT");
    expect(purchase.purchaseNumber).toMatch(/^PO-\d{8}-\d{4}$/);

    const item = purchaseItemRows[0];
    expect(item.enteredQuantity.toString()).toBe("2");
    expect(item.unitSnapshot).toBe("karton");
    expect(item.conversionFactorSnapshot.toString()).toBe("10");
    expect(item.baseQuantity.toString()).toBe("20");
    expect(item.purchasePrice.toString()).toBe("100000");
    expect(item.baseUnitPrice.toString()).toBe("10000");
    expect(item.lineTotal.toString()).toBe("200000");
    expect(purchase.totalAmount.toString()).toBe("200000");
    expect(purchase.supplierId).toBe(SUPPLIER);
    expect(purchase.warehouseId).toBe(WH);
  });

  it("supports base-unit lines without unitId", async () => {
    const result = await createPurchaseAction(
      undefined,
      createForm({
        items: itemsJson([
          { productId: PROD2, quantity: 5, purchasePrice: 5000 },
        ]),
      }),
    );
    expect(result.ok).toBe(true);
    const item = purchaseItemRows[0];
    expect(item.unitSnapshot).toBe("pcs");
    expect(item.baseQuantity.toString()).toBe("5");
    expect(item.baseUnitPrice.toString()).toBe("5000");
  });

  it("rejects duplicate product lines", async () => {
    const result = await createPurchaseAction(
      undefined,
      createForm({
        items: itemsJson([
          { productId: PROD, quantity: 1, purchasePrice: 1000 },
          { productId: PROD, quantity: 2, purchasePrice: 1000 },
        ]),
      }),
    );
    expect(result.ok).toBe(false);
    expect(purchaseRows).toHaveLength(0);
  });

  it("rejects a CUSTOMER-only partner", async () => {
    const result = await createPurchaseAction(
      undefined,
      createForm({
        supplierId: "77777777-7777-4777-8777-777777777772",
      }),
    );
    expect(result.ok).toBe(false);
    expect(purchaseRows).toHaveLength(0);
  });

  it("rejects an inactive supplier", async () => {
    const result = await createPurchaseAction(
      undefined,
      createForm({
        supplierId: "77777777-7777-4777-8777-777777777773",
      }),
    );
    expect(result.ok).toBe(false);
    expect(purchaseRows).toHaveLength(0);
  });

  it("rejects an unknown supplier", async () => {
    const result = await createPurchaseAction(
      undefined,
      createForm({ supplierId: "99999999-9999-4999-8999-999999999999" }),
    );
    expect(result.ok).toBe(false);
    expect(purchaseRows).toHaveLength(0);
  });

  it("rejects an inactive product", async () => {
    productRows.find((row) => row.id === PROD2)!.isActive = false;
    const result = await createPurchaseAction(
      undefined,
      createForm({
        items: itemsJson([
          { productId: PROD2, quantity: 1, purchasePrice: 1000 },
        ]),
      }),
    );
    expect(result.ok).toBe(false);
    expect(purchaseRows).toHaveLength(0);
  });

  it("rejects an invalid unit", async () => {
    const result = await createPurchaseAction(
      undefined,
      createForm({
        items: itemsJson([
          {
            productId: PROD,
            quantity: 1,
            unitId: "88888888-8888-4888-8888-888888888888",
            purchasePrice: 1000,
          },
        ]),
      }),
    );
    expect(result.ok).toBe(false);
    expect(purchaseRows).toHaveLength(0);
  });

  it("rejects cross-company warehouse", async () => {
    const result = await createPurchaseAction(
      undefined,
      createForm({ warehouseId: "55555555-5555-4555-8555-555555555552" }),
    );
    expect(result.ok).toBe(false);
    expect(purchaseRows).toHaveLength(0);
  });

});

describe("submitPurchaseAction", () => {
  it("transitions DRAFT to ORDERED once", async () => {
    const purchaseId = await createOrderedPurchase();
    const purchase = purchaseRows[0];
    expect(purchase.status).toBe("ORDERED");
    expect(purchase.orderedAt).toBeInstanceOf(Date);

    const again = await submitPurchaseAction(
      undefined,
      fd({ purchaseId }),
    );
    expect(again.ok).toBe(false);
    // Stok tidak berubah saat submit.
    expect(productStockRows[0].quantity.toString()).toBe("0");
    expect(stockMovementRows).toHaveLength(0);
  });
});

describe("receivePurchaseAction", () => {
  it("receives partial quantity using the stored conversion snapshot", async () => {
    const purchaseId = await createOrderedPurchase();
    const item = purchaseItemRows[0];

    const result = await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: "99999999-1111-4999-8999-999999999991",
        items: itemsJson([{ purchaseItemId: item.id, quantity: 1 }]),
      }),
    );
    expect(result.ok).toBe(true);

    // 1 karton x 10 = 10 pcs masuk stok.
    expect(productStockRows[0].quantity.toString()).toBe("10");
    expect(productRows[0].stockQuantity.toString()).toBe("10");

    const movement = stockMovementRows[0];
    expect(movement.movementType).toBe("PURCHASE_IN");
    expect(movement.referenceType).toBe("PURCHASE_RECEIPT");
    expect(movement.referenceId).toBe(purchaseReceiptRows[0].id);
    expect(movement.warehouseId).toBe(WH);
    expect(movement.quantityDelta.toString()).toBe("10");

    expect(purchaseItemRows[0].receivedBaseQuantity.toString()).toBe("10");
    expect(purchaseRows[0].status).toBe("PARTIALLY_RECEIVED");

    const receiptItem = purchaseReceiptItemRows[0];
    expect(receiptItem.enteredQuantity.toString()).toBe("1");
    expect(receiptItem.unitSnapshot).toBe("karton");
    expect(receiptItem.baseQuantity.toString()).toBe("10");

    // Last purchase cost per base unit.
    expect(productRows[0].purchasePrice.toString()).toBe("10000");
  });

  it("completes the purchase on the final receipt", async () => {
    const purchaseId = await createOrderedPurchase();
    const itemId = purchaseItemRows[0].id;

    await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: "99999999-1111-4999-8999-999999999991",
        items: itemsJson([{ purchaseItemId: itemId, quantity: 1 }]),
      }),
    );
    const second = await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: "99999999-1111-4999-8999-999999999992",
        items: itemsJson([{ purchaseItemId: itemId, quantity: 1 }]),
      }),
    );
    expect(second.ok).toBe(true);

    expect(purchaseRows[0].status).toBe("RECEIVED");
    expect(purchaseRows[0].receivedAt).toBeInstanceOf(Date);
    expect(purchaseItemRows[0].receivedBaseQuantity.toString()).toBe("20");
    expect(productStockRows[0].quantity.toString()).toBe("20");
    expect(productRows[0].stockQuantity.toString()).toBe("20");
    expect(purchaseReceiptRows).toHaveLength(2);
    expect(stockMovementRows).toHaveLength(2);
  });

  it("rejects over-receipt beyond the ordered quantity", async () => {
    const purchaseId = await createOrderedPurchase();
    const itemId = purchaseItemRows[0].id;

    const result = await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: "99999999-1111-4999-8999-999999999993",
        items: itemsJson([{ purchaseItemId: itemId, quantity: 3 }]),
      }),
    );
    expect(result.ok).toBe(false);
    expect(productStockRows[0].quantity.toString()).toBe("0");
    expect(purchaseReceiptRows).toHaveLength(0);
    expect(purchaseRows[0].status).toBe("ORDERED");
  });

  it("rejects receiving a DRAFT purchase", async () => {
    const created = await createPurchaseAction(undefined, createForm());
    expect(created.ok).toBe(true);
    const purchaseId = created.ok ? created.id! : "";
    const itemId = purchaseItemRows[0].id;

    const result = await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: "99999999-1111-4999-8999-999999999994",
        items: itemsJson([{ purchaseItemId: itemId, quantity: 1 }]),
      }),
    );
    expect(result.ok).toBe(false);
    expect(productStockRows[0].quantity.toString()).toBe("0");
  });

  it("is idempotent on clientRequestId", async () => {
    const purchaseId = await createOrderedPurchase();
    const itemId = purchaseItemRows[0].id;
    const requestId = "99999999-1111-4999-8999-999999999995";

    const first = await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: requestId,
        items: itemsJson([{ purchaseItemId: itemId, quantity: 1 }]),
      }),
    );
    expect(first.ok).toBe(true);

    const second = await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: requestId,
        items: itemsJson([{ purchaseItemId: itemId, quantity: 1 }]),
      }),
    );
    expect(second.ok).toBe(true);

    // Stok hanya bertambah sekali.
    expect(productStockRows[0].quantity.toString()).toBe("10");
    expect(purchaseReceiptRows).toHaveLength(1);
    expect(stockMovementRows).toHaveLength(1);
  });

  it("rejects receiving from another company", async () => {
    const purchaseId = await createOrderedPurchase();
    const itemId = purchaseItemRows[0].id;
    requireActionUserMock.mockResolvedValue({
      ...USER,
      companyId: "co-b",
    } as never);

    const result = await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: "99999999-1111-4999-8999-999999999996",
        items: itemsJson([{ purchaseItemId: itemId, quantity: 1 }]),
      }),
    );
    expect(result.ok).toBe(false);
    expect(productStockRows[0].quantity.toString()).toBe("0");
  });
});

describe("cancelPurchaseAction", () => {
  it("cancels a DRAFT purchase", async () => {
    const created = await createPurchaseAction(undefined, createForm());
    const purchaseId = created.ok ? created.id! : "";
    const result = await cancelPurchaseAction(
      undefined,
      fd({ purchaseId }),
    );
    expect(result.ok).toBe(true);
    expect(purchaseRows[0].status).toBe("CANCELLED");
    expect(purchaseRows[0].cancelledAt).toBeInstanceOf(Date);
  });

  it("cancels an ORDERED purchase with nothing received", async () => {
    const purchaseId = await createOrderedPurchase();
    const result = await cancelPurchaseAction(
      undefined,
      fd({ purchaseId }),
    );
    expect(result.ok).toBe(true);
    expect(purchaseRows[0].status).toBe("CANCELLED");
  });

  it("rejects cancelling a partially received purchase", async () => {
    const purchaseId = await createOrderedPurchase();
    const itemId = purchaseItemRows[0].id;
    await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: "99999999-1111-4999-8999-999999999997",
        items: itemsJson([{ purchaseItemId: itemId, quantity: 1 }]),
      }),
    );

    const result = await cancelPurchaseAction(
      undefined,
      fd({ purchaseId }),
    );
    expect(result.ok).toBe(false);
    expect(purchaseRows[0].status).toBe("PARTIALLY_RECEIVED");
    // Stok yang sudah diterima tetap utuh.
    expect(productStockRows[0].quantity.toString()).toBe("10");
  });
});

describe("updatePurchaseAction", () => {
  it("replaces items on a DRAFT purchase", async () => {
    const created = await createPurchaseAction(undefined, createForm());
    const purchaseId = created.ok ? created.id! : "";

    const result = await updatePurchaseAction(
      undefined,
      createForm({
        purchaseId,
        items: itemsJson([
          { productId: PROD2, quantity: 3, purchasePrice: 7000 },
        ]),
      }),
    );
    expect(result.ok).toBe(true);
    expect(purchaseItemRows).toHaveLength(1);
    expect(purchaseItemRows[0].productId).toBe(PROD2);
    expect(purchaseItemRows[0].baseQuantity.toString()).toBe("3");
    expect(purchaseRows[0].totalAmount.toString()).toBe("21000");
  });

  it("rejects editing an ORDERED purchase", async () => {
    const purchaseId = await createOrderedPurchase();
    const result = await updatePurchaseAction(
      undefined,
      createForm({ purchaseId }),
    );
    expect(result.ok).toBe(false);
    expect(purchaseItemRows).toHaveLength(1);
  });
});

describe("stock invariant", () => {
  it("keeps SUM(product_stocks) = products.stock_quantity", async () => {
    const purchaseId = await createOrderedPurchase();
    const itemId = purchaseItemRows[0].id;
    await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: "99999999-1111-4999-8999-999999999998",
        items: itemsJson([{ purchaseItemId: itemId, quantity: 1.5 }]),
      }),
    );

    const product = productRows.find((row) => row.id === PROD)!;
    const sum = productStockRows
      .filter((row) => row.productId === PROD)
      .reduce((total, row) => total.add(row.quantity), new Prisma.Decimal(0));
    expect(sum.toString()).toBe(product.stockQuantity.toString());
    expect(sum.toString()).toBe("15");
  });
});

describe("purchase receipt costing", () => {
  async function receiveFull() {
    const purchaseId = await createOrderedPurchase();
    const result = await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: "99999999-1111-4999-8999-999999999997",
        items: itemsJson([
          { purchaseItemId: purchaseItemRows[0].id, quantity: 2 },
        ]),
      }),
    );
    expect(result.ok).toBe(true);
    return purchaseId;
  }

  it("creates no cost records under LAST_COST", async () => {
    await receiveFull();
    expect(costLayerRows).toHaveLength(0);
    expect(costBalanceRows).toHaveLength(0);
  });

  it("creates a PURCHASE_RECEIPT layer under FIFO", async () => {
    await fakeInventoryPrisma.company.updateMany({
      where: { costingActivatedAt: null },
      data: { costingMethod: "FIFO", costingActivatedAt: new Date() },
    });
    await receiveFull();
    expect(costLayerRows).toHaveLength(1);
    const layer = costLayerRows[0];
    expect(layer.sourceType).toBe("PURCHASE_RECEIPT");
    expect(layer.sourceId).toBe(purchaseReceiptItemRows[0].id);
    expect(layer.quantityRemaining.toString()).toBe("20");
    expect(layer.unitCost.toString()).toBe("10000");
    expect(productRows[0].purchasePrice.toString()).toBe("10000");
  });

  it("blends the receipt into ProductCostBalance under WEIGHTED_AVERAGE", async () => {
    await fakeInventoryPrisma.company.updateMany({
      where: { costingActivatedAt: null },
      data: { costingMethod: "WEIGHTED_AVERAGE", costingActivatedAt: new Date() },
    });
    await receiveFull();
    expect(costBalanceRows).toHaveLength(1);
    const balance = costBalanceRows[0];
    expect(balance.totalQuantity.toString()).toBe("20");
    expect(balance.totalValue.toString()).toBe("200000");
    expect(balance.averageUnitCost.toString()).toBe("10000");
    expect(costLayerRows).toHaveLength(0);
  });
});

describe("receivePurchaseAction input VAT", () => {
  const IN_VAT = "99999999-0000-4000-8000-0000000000b1";

  function seedPkpInputVat() {
    accountRows.push(
      makeAccount({
        id: IN_VAT,
        companyId: "co-a",
        name: "PPN Masukan",
        type: "ASSET",
      }),
    );
    taxAccountMappingRows.push({
      id: "map-in-vat",
      companyId: "co-a",
      purpose: "INPUT_VAT",
      accountId: IN_VAT,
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
  }

  function receiveFd(purchaseId: string, itemId: string, vat = true) {
    return fd({
      purchaseId,
      clientRequestId: "99999999-1111-4999-8999-9999999999a1",
      items: itemsJson([{ purchaseItemId: itemId, quantity: 2 }]),
      inputVatAmount: "22000",
      vatRecoverable: vat ? "on" : "",
      taxInvoiceNumber: "010.000-24.00000001",
      taxInvoiceDate: "2026-11-01",
    });
  }

  it("posts Dr INPUT_VAT / splits payable when PKP and recoverable", async () => {
    seedPkpInputVat();
    const purchaseId = await createOrderedPurchase();
    const itemId = purchaseItemRows[0].id;

    const result = await receivePurchaseAction(
      undefined,
      receiveFd(purchaseId, itemId),
    );
    expect(result.ok).toBe(true);

    // 2 karton x 10 x 10000 = 200.000 receipt value; +22.000 PPN = 222.000 payable.
    const receipt = purchaseReceiptRows[0];
    expect(receipt.inputVatAmount?.toString()).toBe("22000");
    expect(receipt.vatRecoverable).toBe(true);

    const journal = journalEntryRows.find(
      (j) => j.sourceType === "PURCHASE_RECEIPT",
    );
    expect(journal).toBeDefined();
    const lines = journalEntryLineRows.filter(
      (l) => l.journalEntryId === journal!.id,
    );
    const byAccount = new Map(lines.map((l) => [l.accountId, l]));

    expect(byAccount.get(JOURNAL_TEST_ACCOUNTS.INVENTORY)!.debit.toString()).toBe("200000");
    expect(byAccount.get(IN_VAT)!.debit.toString()).toBe("22000");
    expect(byAccount.get(JOURNAL_TEST_ACCOUNTS.PAYABLE)!.credit.toString()).toBe("222000");

    const totalDebit = lines.reduce((s, l) => s.add(l.debit), new Prisma.Decimal(0));
    const totalCredit = lines.reduce((s, l) => s.add(l.credit), new Prisma.Decimal(0));
    expect(totalDebit.toString()).toBe(totalCredit.toString());
  });

  it("capitalizes input VAT into inventory when company is not PKP", async () => {
    const purchaseId = await createOrderedPurchase();
    const itemId = purchaseItemRows[0].id;

    const result = await receivePurchaseAction(
      undefined,
      receiveFd(purchaseId, itemId),
    );
    expect(result.ok).toBe(true);

    const journal = journalEntryRows.find(
      (j) => j.sourceType === "PURCHASE_RECEIPT",
    );
    const lines = journalEntryLineRows.filter(
      (l) => l.journalEntryId === journal!.id,
    );
    const byAccount = new Map(lines.map((l) => [l.accountId, l]));

    // No INPUT_VAT line; full 222.000 debited to inventory, 222.000 credited payable.
    expect(lines.find((l) => l.debit.toString() === "22000")).toBeUndefined();
    expect(byAccount.get(JOURNAL_TEST_ACCOUNTS.INVENTORY)!.debit.toString()).toBe("222000");
    expect(byAccount.get(JOURNAL_TEST_ACCOUNTS.PAYABLE)!.credit.toString()).toBe("222000");
  });
});
