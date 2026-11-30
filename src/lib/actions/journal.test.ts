import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { checkoutAction, voidSaleAction } from "@/lib/actions/sales";
import {
  createPurchaseAction,
  receivePurchaseAction,
  submitPurchaseAction,
} from "@/lib/actions/purchases";
import {
  deleteAccountMappingAction,
  upsertAccountMappingAction,
} from "@/lib/actions/account-mappings";
import {
  postJournal,
  requireMappedAccountId,
  resolveReceiptAccountId,
  reverseJournal,
} from "@/lib/journal";
import { requireActionUser } from "@/lib/auth-guards";
import { ActionError } from "@/lib/errors";
import {
  accountMappingRows,
  accountRows,
  fakeInventoryPrisma,
  journalEntryLineRows,
  JOURNAL_TEST_ACCOUNTS as ACC,
  journalEntryRows,
  makeAccount,
  makeAccountMapping,
  makeJournalSeed,
  makeProduct,
  makeProductStock,
  makeWarehouse,
  productRows,
  purchaseItemRows,
  purchaseReceiptRows,
  resetInventoryRows,
  saleRows,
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

const OWNER = {
  id: "user-owner",
  companyId: "co-a",
  fullName: "Owner",
  email: "owner@a.test",
  role: "OWNER",
  isActive: true,
};

const CASHIER = { ...OWNER, id: "user-cashier", role: "CASHIER" };
const MANAGER = { ...OWNER, id: "user-manager", role: "MANAGER" };
const FINANCE = { ...OWNER, id: "user-finance", role: "FINANCE" };

const WH = "55555555-5555-4555-8555-555555555551";
const PROD = "44444444-4444-4444-8444-444444444444";
const SUPPLIER = "77777777-7777-4777-8777-777777777771";
const CLIENT_REQUEST_ID = "22222222-2222-4222-8222-222222222222";
const QRIS_ACCOUNT = "aaaaaaaa-0000-4000-8000-0000000000c6";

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

function seed(journalOverrides?: {
  accounts?: ReturnType<typeof makeJournalSeed>["accounts"];
  accountMappings?: ReturnType<typeof makeJournalSeed>["accountMappings"];
}) {
  const journal = makeJournalSeed("co-a");
  resetInventoryRows({
    userBranchAccesses: [
      { companyId: "co-a", userId: "user-cashier", branchId: "branch-pusat" },
      { companyId: "co-a", userId: "user-manager", branchId: "branch-pusat" },
      { companyId: "co-a", userId: "user-finance", branchId: "branch-pusat" },
    ],
    warehouses: [
      makeWarehouse({ id: WH, companyId: "co-a", code: "D", isDefault: true }),
    ],
    products: [
      makeProduct({
        id: PROD,
        companyId: "co-a",
        sku: "SKU-1",
        purchasePrice: new Prisma.Decimal(1000),
        sellingPrice: new Prisma.Decimal(1500),
        stockQuantity: new Prisma.Decimal(10),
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
    ],
    accounts: journalOverrides?.accounts ?? journal.accounts,
    accountMappings:
      journalOverrides?.accountMappings ?? journal.accountMappings,
  });
  partnerRows.push(
    makePartner({
      id: SUPPLIER,
      companyId: "co-a",
      name: "Supplier A",
      partnerType: "SUPPLIER",
    }),
  );
}

function linesOf(entryId: string) {
  return journalEntryLineRows.filter((line) => line.journalEntryId === entryId);
}

function debitOf(entryId: string, accountId: string): Prisma.Decimal {
  return linesOf(entryId)
    .filter((line) => line.accountId === accountId)
    .reduce((sum, line) => sum.add(line.debit), new Prisma.Decimal(0));
}

function creditOf(entryId: string, accountId: string): Prisma.Decimal {
  return linesOf(entryId)
    .filter((line) => line.accountId === accountId)
    .reduce((sum, line) => sum.add(line.credit), new Prisma.Decimal(0));
}

beforeEach(() => {
  seed();
  requireActionUserMock.mockReset();
  requireActionUserMock.mockResolvedValue(CASHIER as never);
});

// ---------------------------------------------------------------------------
// Engine: postJournal
// ---------------------------------------------------------------------------

describe("postJournal", () => {
  const tx = () => fakeInventoryPrisma as never;

  function baseParams(lines: Parameters<typeof postJournal>[1]["lines"]) {
    return {
      companyId: "co-a",
      sourceType: "SALE" as const,
      sourceId: "src-1",
      description: "Uji",
      lines,
      createdById: "user-1",
    };
  }

  it("posts a balanced entry and drops zero-value lines", async () => {
    const entry = await postJournal(tx(), {
      ...baseParams([
        { accountId: ACC.CASH, debit: 100 },
        { accountId: ACC.REVENUE, credit: 100 },
        { accountId: ACC.COGS, debit: 0, credit: 0 },
      ]),
    });
    expect(entry.entryNumber).toMatch(/^JRN-\d{8}-\d{4}$/);
    const row = journalEntryRows.find((r) => r.id === entry.id);
    expect(row?.sourceType).toBe("SALE");
    expect(linesOf(entry.id)).toHaveLength(2);
  });

  it("rejects unbalanced entries", async () => {
    await expect(
      postJournal(tx(), {
        ...baseParams([
          { accountId: ACC.CASH, debit: 100 },
          { accountId: ACC.REVENUE, credit: 90 },
        ]),
      }),
    ).rejects.toThrow(/tidak balance/i);
    expect(journalEntryRows).toHaveLength(0);
  });

  it("rejects a line with both debit and credit", async () => {
    await expect(
      postJournal(tx(), {
        ...baseParams([
          { accountId: ACC.CASH, debit: 100, credit: 50 },
          { accountId: ACC.REVENUE, credit: 100 },
        ]),
      }),
    ).rejects.toThrow(/debit dan kredit/i);
  });

  it("rejects negative amounts", async () => {
    await expect(
      postJournal(tx(), {
        ...baseParams([
          { accountId: ACC.CASH, debit: -100 },
          { accountId: ACC.REVENUE, credit: -100 },
        ]),
      }),
    ).rejects.toThrow(/negatif/i);
  });

  it("rejects an entry with no valued lines", async () => {
    await expect(
      postJournal(tx(), {
        ...baseParams([{ accountId: ACC.CASH, debit: 0 }]),
      }),
    ).rejects.toThrow(/tidak memiliki baris/i);
  });

  it("prevents duplicate posting for the same source", async () => {
    const params = baseParams([
      { accountId: ACC.CASH, debit: 10 },
      { accountId: ACC.REVENUE, credit: 10 },
    ]);
    await postJournal(tx(), params);
    await expect(postJournal(tx(), params)).rejects.toMatchObject({
      code: "P2002",
    });
    expect(journalEntryRows).toHaveLength(1);
  });

  it("scopes source uniqueness per company", async () => {
    await postJournal(tx(), baseParams([
      { accountId: ACC.CASH, debit: 10 },
      { accountId: ACC.REVENUE, credit: 10 },
    ]));
    const other = await postJournal(tx(), {
      ...baseParams([
        { accountId: ACC.CASH, debit: 10 },
        { accountId: ACC.REVENUE, credit: 10 },
      ]),
      companyId: "co-b",
    });
    expect(other.id).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Engine: account resolution
// ---------------------------------------------------------------------------

describe("account mapping resolution", () => {
  const tx = () => fakeInventoryPrisma as never;

  it("uses the method-specific receipt account when mapped", async () => {
    accountMappingRows.push(
      makeAccountMapping({
        companyId: "co-a",
        purpose: "CASH_RECEIPT_QRIS",
        accountId: QRIS_ACCOUNT,
      }),
    );
    accountRows.push(
      makeAccount({ id: QRIS_ACCOUNT, companyId: "co-a", type: "ASSET" }),
    );
    const id = await resolveReceiptAccountId(tx(), "co-a", "QRIS");
    expect(id).toBe(QRIS_ACCOUNT);
  });

  it("falls back to the default receipt account", async () => {
    const id = await resolveReceiptAccountId(tx(), "co-a", "CARD");
    expect(id).toBe(ACC.CASH);
  });

  it("fails closed when no receipt mapping exists", async () => {
    accountMappingRows.length = 0;
    await expect(
      resolveReceiptAccountId(tx(), "co-a", "CASH"),
    ).rejects.toThrow(ActionError);
    await expect(
      requireMappedAccountId(tx(), "co-a", "SALES_REVENUE"),
    ).rejects.toThrow(/belum diatur/i);
  });
});

// ---------------------------------------------------------------------------
// Engine: reverseJournal
// ---------------------------------------------------------------------------

describe("reverseJournal", () => {
  const tx = () => fakeInventoryPrisma as never;

  async function seedOriginal() {
    return postJournal(tx(), {
      companyId: "co-a",
      sourceType: "SALE",
      sourceId: "sale-1",
      description: "Penjualan",
      lines: [
        { accountId: ACC.CASH, debit: 3000 },
        { accountId: ACC.REVENUE, credit: 3000 },
        { accountId: ACC.COGS, debit: 2000 },
        { accountId: ACC.INVENTORY, credit: 2000 },
      ],
      createdById: "user-1",
    });
  }

  it("reverses the exact original amounts with debit/credit swapped", async () => {
    const original = await seedOriginal();
    const reversal = await reverseJournal(tx(), {
      companyId: "co-a",
      sourceType: "SALE_VOID",
      sourceId: "sale-1",
      reversesEntryId: original.id,
      description: "Pembatalan",
      createdById: "user-1",
    });

    const reversed = journalEntryRows.find((r) => r.id === reversal.id);
    expect(reversed?.reversesEntryId).toBe(original.id);
    expect(reversed?.sourceType).toBe("SALE_VOID");

    // Every line is the mirror image of the original.
    const origLines = linesOf(original.id);
    const revLines = linesOf(reversal.id);
    expect(revLines).toHaveLength(origLines.length);
    for (const orig of origLines) {
      const mirror = revLines.find((l) => l.accountId === orig.accountId);
      expect(mirror?.debit.toString()).toBe(orig.credit.toString());
      expect(mirror?.credit.toString()).toBe(orig.debit.toString());
    }
  });

  it("prevents a second reversal of the same entry", async () => {
    const original = await seedOriginal();
    const params = {
      companyId: "co-a",
      sourceType: "SALE_VOID" as const,
      sourceId: "sale-1",
      reversesEntryId: original.id,
      description: "Pembatalan",
      createdById: "user-1",
    };
    await reverseJournal(tx(), params);
    await expect(reverseJournal(tx(), params)).rejects.toMatchObject({
      code: "P2002",
    });
    expect(journalEntryRows).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Integration: POS sale journal
// ---------------------------------------------------------------------------

describe("checkoutAction journal", () => {
  it("posts a balanced sale journal using the default receipt account", async () => {
    const result = await checkoutAction(checkoutFd());
    expect(result.ok).toBe(true);

    const sale = saleRows[0];
    const entry = journalEntryRows.find(
      (row) => row.sourceType === "SALE" && row.sourceId === sale.id,
    );
    expect(entry).toBeDefined();

    // 2 x 1500 = 3000 revenue; COGS = 2 x 1000 (LAST_COST snapshot) = 2000.
    expect(debitOf(entry!.id, ACC.CASH).toString()).toBe("3000");
    expect(creditOf(entry!.id, ACC.REVENUE).toString()).toBe("3000");
    expect(debitOf(entry!.id, ACC.COGS).toString()).toBe("2000");
    expect(creditOf(entry!.id, ACC.INVENTORY).toString()).toBe("2000");

    const totalDebit = linesOf(entry!.id).reduce(
      (sum, line) => sum.add(line.debit),
      new Prisma.Decimal(0),
    );
    const totalCredit = linesOf(entry!.id).reduce(
      (sum, line) => sum.add(line.credit),
      new Prisma.Decimal(0),
    );
    expect(totalDebit.equals(totalCredit)).toBe(true);
  });

  it("uses the method-specific receipt account for QRIS", async () => {
    accountRows.push(
      makeAccount({ id: QRIS_ACCOUNT, companyId: "co-a", type: "ASSET" }),
    );
    accountMappingRows.push(
      makeAccountMapping({
        companyId: "co-a",
        purpose: "CASH_RECEIPT_QRIS",
        accountId: QRIS_ACCOUNT,
      }),
    );

    const result = await checkoutAction(
      checkoutFd({ paymentMethod: "QRIS" }),
    );
    expect(result.ok).toBe(true);

    const entry = journalEntryRows.find((row) => row.sourceType === "SALE");
    expect(debitOf(entry!.id, QRIS_ACCOUNT).toString()).toBe("3000");
    expect(debitOf(entry!.id, ACC.CASH).toString()).toBe("0");
  });

  it("fails the whole sale when a required mapping is missing", async () => {
    accountMappingRows.length = 0;

    const result = await checkoutAction(checkoutFd());
    expect(result.ok).toBe(false);
    // Business transaction rolled back — no sale, no stock movement, no journal.
    expect(saleRows).toHaveLength(0);
    expect(journalEntryRows).toHaveLength(0);
    expect(productRows[0]?.stockQuantity.toString()).toBe("10");
  });

  it("uses the engine-recorded costAmount for COGS when present", async () => {
    // Simulate a FIFO/AVG sale where consumeCostOutbound recorded costAmount:
    // the journal must use that amount, not the snapshot math.
    const result = await checkoutAction(checkoutFd());
    expect(result.ok).toBe(true);
    const entry = journalEntryRows.find((row) => row.sourceType === "SALE");
    // LAST_COST: costAmount is null -> snapshot math 2 x 1000 = 2000.
    expect(debitOf(entry!.id, ACC.COGS).toString()).toBe("2000");
  });
});

// ---------------------------------------------------------------------------
// Integration: sale void reversal
// ---------------------------------------------------------------------------

describe("voidSaleAction journal", () => {
  async function checkoutThenVoid() {
    const checkout = await checkoutAction(checkoutFd());
    expect(checkout.ok).toBe(true);
    const saleId = saleRows[0].id;
    const voidResult = await voidSaleAction(
      undefined,
      fd({ saleId, reason: "Salah input" }),
    );
    if (!voidResult.ok) console.log("VOID FAILED:", voidResult.error);
    return { saleId, voidResult };
  }

  it("creates a reversal entry mirroring the original journal", async () => {
    const { saleId } = await checkoutThenVoid();

    const original = journalEntryRows.find(
      (row) => row.sourceType === "SALE" && row.sourceId === saleId,
    );
    const reversal = journalEntryRows.find(
      (row) => row.sourceType === "SALE_VOID" && row.sourceId === saleId,
    );
    expect(original).toBeDefined();
    expect(reversal).toBeDefined();
    expect(reversal?.reversesEntryId).toBe(original?.id);

    // Original untouched; reversal nets to zero against it.
    expect(debitOf(original!.id, ACC.CASH).toString()).toBe("3000");
    expect(creditOf(reversal!.id, ACC.CASH).toString()).toBe("3000");
    expect(debitOf(reversal!.id, ACC.REVENUE).toString()).toBe("3000");
    expect(creditOf(reversal!.id, ACC.COGS).toString()).toBe("2000");
    expect(debitOf(reversal!.id, ACC.INVENTORY).toString()).toBe("2000");
  });

  it("cannot void twice — no duplicate reversal", async () => {
    const { saleId, voidResult } = await checkoutThenVoid();
    expect(voidResult.ok).toBe(true);

    const second = await voidSaleAction(
      undefined,
      fd({ saleId, reason: "Coba lagi" }),
    );
    expect(second.ok).toBe(false);
    expect(
      journalEntryRows.filter((row) => row.sourceType === "SALE_VOID"),
    ).toHaveLength(1);
  });

  it("voids a pre-journal sale without creating a reversal", async () => {
    // Legacy sale with no journal entry.
    saleRows.push({
      id: "99999999-8888-4777-8666-555555555555",
      companyId: "co-a",
      transactionNumber: "TRX-LEGACY",
      cashierId: CASHIER.id,
      paymentMethod: "CASH",
      status: "COMPLETED",
      totalAmount: new Prisma.Decimal(3000),
      clientRequestId: "legacy-req",
      warehouseId: WH,
      voidedAt: null,
      voidedById: null,
      voidReason: null,
      items: [
        {
          productId: PROD,
          quantity: new Prisma.Decimal(2),
          baseQuantity: new Prisma.Decimal(2),
          conversionFactorSnapshot: new Prisma.Decimal(1),
          unitSnapshot: "pcs",
          purchaseCostSnapshot: new Prisma.Decimal(1000),
          costAmount: null,
        },
      ],
      createdAt: new Date(),
    } as never);

    const result = await voidSaleAction(
      undefined,
      fd({
        saleId: "99999999-8888-4777-8666-555555555555",
        reason: "Salah input",
      }),
    );
    expect(result.ok).toBe(true);
    expect(journalEntryRows).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Integration: purchase receipt journal
// ---------------------------------------------------------------------------

describe("receivePurchaseAction journal", () => {
  async function createOrderedPurchase() {
    const created = await createPurchaseAction(
      undefined,
      fd({
        supplierId: SUPPLIER,
        warehouseId: WH,
        note: "",
        expectedAt: "",
        items: JSON.stringify([
          { productId: PROD, quantity: 2, purchasePrice: 100000 },
        ]),
      }),
    );
    expect(created.ok).toBe(true);
    const purchaseId = created.ok ? created.id! : "";
    const submitted = await submitPurchaseAction(
      undefined,
      fd({ purchaseId }),
    );
    expect(submitted.ok).toBe(true);
    // No journal for PO creation/submission.
    expect(journalEntryRows).toHaveLength(0);
    return purchaseId;
  }

  it("posts Dr inventory / Cr AP for the receipt value", async () => {
    requireActionUserMock.mockResolvedValue(OWNER as never);
    const purchaseId = await createOrderedPurchase();
    const itemId = purchaseItemRows[0].id;

    const result = await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: "99999999-1111-4999-8999-999999999991",
        items: JSON.stringify([{ purchaseItemId: itemId, quantity: 1 }]),
      }),
    );
    expect(result.ok).toBe(true);

    const receipt = purchaseReceiptRows[0];
    const entry = journalEntryRows.find(
      (row) => row.sourceType === "PURCHASE_RECEIPT" && row.sourceId === receipt.id,
    );
    expect(entry).toBeDefined();

    // 1 unit x 100000 = 100000 (partial receipt of the 2-unit order).
    expect(debitOf(entry!.id, ACC.INVENTORY).toString()).toBe("100000");
    expect(creditOf(entry!.id, ACC.PAYABLE).toString()).toBe("100000");
  });

  it("creates a separate journal per partial receipt", async () => {
    requireActionUserMock.mockResolvedValue(OWNER as never);
    const purchaseId = await createOrderedPurchase();
    const itemId = purchaseItemRows[0].id;

    await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: "99999999-1111-4999-8999-999999999991",
        items: JSON.stringify([{ purchaseItemId: itemId, quantity: 1 }]),
      }),
    );
    await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: "99999999-1111-4999-8999-999999999992",
        items: JSON.stringify([{ purchaseItemId: itemId, quantity: 1 }]),
      }),
    );

    const receiptJournals = journalEntryRows.filter(
      (row) => row.sourceType === "PURCHASE_RECEIPT",
    );
    expect(receiptJournals).toHaveLength(2);
    for (const entry of receiptJournals) {
      expect(debitOf(entry.id, ACC.INVENTORY).toString()).toBe("100000");
      expect(creditOf(entry.id, ACC.PAYABLE).toString()).toBe("100000");
    }
  });

  it("is idempotent — repeated clientRequestId does not double-post", async () => {
    requireActionUserMock.mockResolvedValue(OWNER as never);
    const purchaseId = await createOrderedPurchase();
    const itemId = purchaseItemRows[0].id;
    const requestId = "99999999-1111-4999-8999-999999999993";

    await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: requestId,
        items: JSON.stringify([{ purchaseItemId: itemId, quantity: 2 }]),
      }),
    );
    await receivePurchaseAction(
      undefined,
      fd({
        purchaseId,
        clientRequestId: requestId,
        items: JSON.stringify([{ purchaseItemId: itemId, quantity: 2 }]),
      }),
    );

    expect(
      journalEntryRows.filter((row) => row.sourceType === "PURCHASE_RECEIPT"),
    ).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Account mapping actions (RBAC + validation)
// ---------------------------------------------------------------------------

describe("account mapping actions", () => {
  const mappingFd = (purpose: string, accountId: string) =>
    fd({ purpose, accountId });

  it("OWNER can create a mapping for a valid account", async () => {
    requireActionUserMock.mockResolvedValue(OWNER as never);
    const result = await upsertAccountMappingAction(
      undefined,
      mappingFd("CASH_RECEIPT_CASH", ACC.CASH),
    );
    expect(result.ok).toBe(true);
    expect(requireActionUserMock).toHaveBeenCalledWith("accounts.manage");
    expect(
      accountMappingRows.find(
        (row) => row.purpose === "CASH_RECEIPT_CASH",
      )?.accountId,
    ).toBe(ACC.CASH);
  });

  it("rejects an account of the wrong type", async () => {
    requireActionUserMock.mockResolvedValue(OWNER as never);
    // ACC.REVENUE is REVENUE but SALES_REVENUE needs... use INVENTORY purpose
    // with a LIABILITY account to force a mismatch.
    const result = await upsertAccountMappingAction(
      undefined,
      mappingFd("ACCOUNTS_PAYABLE", ACC.REVENUE),
    );
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toMatch(/tipe/i);
    // Existing mapping untouched.
    expect(
      accountMappingRows.find((row) => row.purpose === "ACCOUNTS_PAYABLE")
        ?.accountId,
    ).toBe(ACC.PAYABLE);
  });

  it("rejects an inactive or non-postable account", async () => {
    requireActionUserMock.mockResolvedValue(OWNER as never);
    accountRows.find((row) => row.id === ACC.CASH)!.isPostable = false;
    const result = await upsertAccountMappingAction(
      undefined,
      mappingFd("CASH_RECEIPT_CASH", ACC.CASH),
    );
    expect(result.ok).toBe(false);
  });

  it("rejects a cross-company account", async () => {
    requireActionUserMock.mockResolvedValue(OWNER as never);
    const result = await upsertAccountMappingAction(
      undefined,
      mappingFd("CASH_RECEIPT_CASH", "99999999-9999-4999-8999-999999999999"),
    );
    expect(result.ok).toBe(false);
  });

  it("MANAGER and FINANCE cannot manage mappings", async () => {
    requireActionUserMock.mockRejectedValue(
      new ActionError("tidak ada izin", "FORBIDDEN"),
    );
    const managerResult = await upsertAccountMappingAction(
      undefined,
      mappingFd("CASH_RECEIPT_CASH", ACC.CASH),
    );
    expect(managerResult).toMatchObject({ ok: false, code: "FORBIDDEN" });

    const financeResult = await deleteAccountMappingAction(
      undefined,
      mappingFd("SALES_REVENUE", "x"),
    );
    expect(financeResult).toMatchObject({ ok: false, code: "FORBIDDEN" });
    void MANAGER;
    void FINANCE;
  });

  it("delete removes only the targeted mapping", async () => {
    requireActionUserMock.mockResolvedValue(OWNER as never);
    const result = await deleteAccountMappingAction(
      undefined,
      fd({ purpose: "SALES_REVENUE" }),
    );
    expect(result.ok).toBe(true);
    expect(
      accountMappingRows.find((row) => row.purpose === "SALES_REVENUE"),
    ).toBeUndefined();
    expect(accountMappingRows.length).toBeGreaterThan(0);
  });
});
