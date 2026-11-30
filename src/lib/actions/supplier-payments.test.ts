import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  cancelSupplierPaymentAction,
  createSupplierPaymentAction,
  postSupplierPaymentAction,
  updateSupplierPaymentAction,
  voidSupplierPaymentAction,
} from "@/lib/actions/supplier-payments";
import { getReceiptPayableInfo } from "@/lib/payables";
import { requireActionUser } from "@/lib/auth-guards";
import {
  fakeInventoryPrisma,
  journalEntryLineRows,
  journalEntryRows,
  JOURNAL_TEST_ACCOUNTS as ACC,
  makeJournalEntry,
  makeJournalEntryLine,
  makeJournalSeed,
  makePurchase,
  makePurchaseReceipt,
  makeSupplierPayment,
  makeSupplierPaymentAllocation,
  resetInventoryRows,
  supplierPaymentAllocationRows,
  supplierPaymentRows,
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
  role: "FINANCE",
  isActive: true,
};

const SUPPLIER = "77777777-7777-4777-8777-777777777771";
const SUPPLIER_B = "77777777-7777-4777-8777-777777777772";
const PURCHASE = "88888888-0000-4000-8000-000000000001";
const PURCHASE_B = "88888888-0000-4000-8000-000000000002";
const RECEIPT = "99999999-0000-4000-8000-000000000101";
const RECEIPT_2 = "99999999-0000-4000-8000-000000000102";
const RECEIPT_B = "99999999-0000-4000-8000-000000000103";
const RECEIPT_NOJ = "99999999-0000-4000-8000-000000000104";
const REQUEST_ID = "dddddddd-0000-4000-8000-0000000000f1";

const PAYABLE_TOTAL = new Prisma.Decimal(100000);

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function paymentForm(
  allocations: { receiptId: string; amount: number }[],
  overrides: Record<string, string> = {},
): FormData {
  return fd({
    supplierId: SUPPLIER,
    paymentDate: "2026-02-01",
    paymentMethod: "CASH",
    allocations: JSON.stringify(allocations),
    clientRequestId: REQUEST_ID,
    ...overrides,
  });
}

function seedReceiptJournal(receiptId: string, amount = PAYABLE_TOTAL) {
  const entry = makeJournalEntry({
    id: `jrn-rcpt-${receiptId.slice(-2)}`,
    companyId: "co-a",
    sourceType: "PURCHASE_RECEIPT",
    sourceId: receiptId,
    entryNumber: `JRN-20260102-R${receiptId.slice(-2)}`,
  });
  journalEntryRows.push(entry);
  journalEntryLineRows.push(
    makeJournalEntryLine({
      id: `jrl-dr-${receiptId.slice(-2)}`,
      companyId: "co-a",
      journalEntryId: entry.id,
      accountId: ACC.INVENTORY,
      debit: amount,
    }),
    makeJournalEntryLine({
      id: `jrl-cr-${receiptId.slice(-2)}`,
      companyId: "co-a",
      journalEntryId: entry.id,
      accountId: ACC.PAYABLE,
      credit: amount,
    }),
  );
}

function seed() {
  const journal = makeJournalSeed("co-a");
  resetInventoryRows({
    accounts: journal.accounts,
    accountMappings: journal.accountMappings,
    purchases: [
      makePurchase({
        id: PURCHASE,
        companyId: "co-a",
        purchaseNumber: "PO-2026-0001",
        supplierId: SUPPLIER,
        warehouseId: "55555555-5555-4555-8555-555555555551",
      }),
      makePurchase({
        id: PURCHASE_B,
        companyId: "co-a",
        purchaseNumber: "PO-2026-0002",
        supplierId: SUPPLIER_B,
        warehouseId: "55555555-5555-4555-8555-555555555551",
      }),
    ],
    purchaseReceipts: [
      makePurchaseReceipt({
        id: RECEIPT,
        companyId: "co-a",
        purchaseId: PURCHASE,
        receiptNumber: "RCV-2026-0001",
      }),
      makePurchaseReceipt({
        id: RECEIPT_2,
        companyId: "co-a",
        purchaseId: PURCHASE,
        receiptNumber: "RCV-2026-0002",
      }),
      makePurchaseReceipt({
        id: RECEIPT_B,
        companyId: "co-a",
        purchaseId: PURCHASE_B,
        receiptNumber: "RCV-2026-0003",
      }),
      makePurchaseReceipt({
        id: RECEIPT_NOJ,
        companyId: "co-a",
        purchaseId: PURCHASE,
        receiptNumber: "RCV-2026-0004",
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
      id: SUPPLIER_B,
      companyId: "co-a",
      name: "Supplier B",
      partnerType: "SUPPLIER",
    }),
  );
  seedReceiptJournal(RECEIPT);
  seedReceiptJournal(RECEIPT_2, new Prisma.Decimal(50000));
  seedReceiptJournal(RECEIPT_B);
  // RECEIPT_NOJ intentionally has no PURCHASE_RECEIPT journal.
}

beforeEach(() => {
  vi.clearAllMocks();
  requireActionUserMock.mockResolvedValue(USER as never);
  seed();
});

describe("createSupplierPaymentAction", () => {
  it("creates a DRAFT payment with allocations and is idempotent", async () => {
    const first = await createSupplierPaymentAction(
      undefined,
      paymentForm([{ receiptId: RECEIPT, amount: 40000 }]),
    );
    expect(first.ok).toBe(true);
    expect(supplierPaymentRows).toHaveLength(1);
    expect(supplierPaymentRows[0].status).toBe("DRAFT");
    expect(supplierPaymentRows[0].amount.toString()).toBe("40000");
    expect(supplierPaymentAllocationRows).toHaveLength(1);
    expect(supplierPaymentAllocationRows[0].receiptId).toBe(RECEIPT);

    const second = await createSupplierPaymentAction(
      undefined,
      paymentForm([{ receiptId: RECEIPT, amount: 40000 }]),
    );
    expect(second.ok).toBe(true);
    expect(supplierPaymentRows).toHaveLength(1);
  });

  it("rejects duplicate receipt allocations in one payment", async () => {
    const result = await createSupplierPaymentAction(
      undefined,
      paymentForm([
        { receiptId: RECEIPT, amount: 10000 },
        { receiptId: RECEIPT, amount: 20000 },
      ]),
    );
    expect(result.ok).toBe(false);
    expect(supplierPaymentRows).toHaveLength(0);
  });

  it("rejects receipts of another supplier", async () => {
    const result = await createSupplierPaymentAction(
      undefined,
      paymentForm([{ receiptId: RECEIPT_B, amount: 10000 }]),
    );
    expect(result.ok).toBe(false);
    expect(supplierPaymentRows).toHaveLength(0);
  });

  it("rejects receipts without a posted receipt journal", async () => {
    const result = await createSupplierPaymentAction(
      undefined,
      paymentForm([{ receiptId: RECEIPT_NOJ, amount: 10000 }]),
    );
    expect(result.ok).toBe(false);
    expect(supplierPaymentRows).toHaveLength(0);
  });
});

describe("postSupplierPaymentAction", () => {
  async function createPostedPayment(
    allocations: { receiptId: string; amount: number }[],
  ) {
    const created = await createSupplierPaymentAction(
      undefined,
      paymentForm(allocations),
    );
    expect(created.ok).toBe(true);
    const paymentId = supplierPaymentRows[0].id;
    const posted = await postSupplierPaymentAction(
      undefined,
      fd({ paymentId }),
    );
    expect(posted.ok).toBe(true);
    return paymentId;
  }

  it("posts Dr AP / Cr cash and reduces outstanding", async () => {
    await createPostedPayment([{ receiptId: RECEIPT, amount: 40000 }]);

    const paymentJournals = journalEntryRows.filter(
      (row) => row.sourceType === "SUPPLIER_PAYMENT",
    );
    expect(paymentJournals).toHaveLength(1);
    const lines = journalEntryLineRows.filter(
      (line) => line.journalEntryId === paymentJournals[0].id,
    );
    const debit = lines.find((line) => line.accountId === ACC.PAYABLE);
    const credit = lines.find((line) => line.accountId === ACC.CASH);
    expect(debit?.debit.toString()).toBe("40000");
    expect(credit?.credit.toString()).toBe("40000");
    const totalDebit = lines.reduce((s, l) => s.add(l.debit), new Prisma.Decimal(0));
    const totalCredit = lines.reduce((s, l) => s.add(l.credit), new Prisma.Decimal(0));
    expect(totalDebit.equals(totalCredit)).toBe(true);

    const payables = await getReceiptPayableInfo(fakeInventoryPrisma as never, "co-a", [
      RECEIPT,
    ]);
    expect(payables.get(RECEIPT)!.outstanding.toString()).toBe("60000");
    expect(payables.get(RECEIPT)!.paidAmount.toString()).toBe("40000");
  });

  it("supports multiple sequential payments against one receipt", async () => {
    await createPostedPayment([{ receiptId: RECEIPT, amount: 40000 }]);

    // Second payment needs a fresh clientRequestId.
    const second = await createSupplierPaymentAction(
      undefined,
      paymentForm([{ receiptId: RECEIPT, amount: 30000 }], {
        clientRequestId: "dddddddd-0000-4000-8000-0000000000f2",
      }),
    );
    expect(second.ok).toBe(true);
    const posted = await postSupplierPaymentAction(
      undefined,
      fd({ paymentId: supplierPaymentRows[1].id }),
    );
    expect(posted.ok).toBe(true);

    const payables = await getReceiptPayableInfo(fakeInventoryPrisma as never, "co-a", [
      RECEIPT,
    ]);
    expect(payables.get(RECEIPT)!.paidAmount.toString()).toBe("70000");
    expect(payables.get(RECEIPT)!.outstanding.toString()).toBe("30000");
  });

  it("one payment covering multiple receipts creates a single balanced journal", async () => {
    await createPostedPayment([
      { receiptId: RECEIPT, amount: 40000 },
      { receiptId: RECEIPT_2, amount: 20000 },
    ]);

    expect(supplierPaymentRows[0].amount.toString()).toBe("60000");
    const paymentJournals = journalEntryRows.filter(
      (row) => row.sourceType === "SUPPLIER_PAYMENT",
    );
    expect(paymentJournals).toHaveLength(1);
    const lines = journalEntryLineRows.filter(
      (line) => line.journalEntryId === paymentJournals[0].id,
    );
    // Two AP debit lines (one per receipt journal account share) + one credit.
    const debits = lines.filter((line) => line.debit.gt(0));
    const credits = lines.filter((line) => line.credit.gt(0));
    expect(credits).toHaveLength(1);
    expect(credits[0].accountId).toBe(ACC.CASH);
    expect(credits[0].credit.toString()).toBe("60000");
    const debitTotal = debits.reduce(
      (s, l) => s.add(l.debit),
      new Prisma.Decimal(0),
    );
    expect(debitTotal.toString()).toBe("60000");
    // Both receipts draw down the same AP account → aggregated into one line.
    expect(debits).toHaveLength(1);
    expect(debits[0].accountId).toBe(ACC.PAYABLE);
  });

  it("rejects posting when an allocation exceeds outstanding", async () => {
    const created = await createSupplierPaymentAction(
      undefined,
      paymentForm([{ receiptId: RECEIPT, amount: 150000 }]),
    );
    expect(created.ok).toBe(true);
    const posted = await postSupplierPaymentAction(
      undefined,
      fd({ paymentId: supplierPaymentRows[0].id }),
    );
    expect(posted.ok).toBe(false);
    // Transaction rolled back: still DRAFT, no journal.
    expect(supplierPaymentRows[0].status).toBe("DRAFT");
    expect(
      journalEntryRows.filter((row) => row.sourceType === "SUPPLIER_PAYMENT"),
    ).toHaveLength(0);
  });

  it("blocks duplicate posting", async () => {
    const paymentId = await (async () => {
      await createSupplierPaymentAction(
        undefined,
        paymentForm([{ receiptId: RECEIPT, amount: 10000 }]),
      );
      return supplierPaymentRows[0].id;
    })();
    await postSupplierPaymentAction(undefined, fd({ paymentId }));
    const again = await postSupplierPaymentAction(undefined, fd({ paymentId }));
    expect(again.ok).toBe(false);
    expect(
      journalEntryRows.filter((row) => row.sourceType === "SUPPLIER_PAYMENT"),
    ).toHaveLength(1);
  });
});

describe("voidSupplierPaymentAction", () => {
  it("reverses the journal exactly and restores outstanding", async () => {
    await createSupplierPaymentAction(
      undefined,
      paymentForm([{ receiptId: RECEIPT, amount: 40000 }]),
    );
    const paymentId = supplierPaymentRows[0].id;
    await postSupplierPaymentAction(undefined, fd({ paymentId }));

    const voided = await voidSupplierPaymentAction(
      undefined,
      fd({ paymentId, reason: "Transfer salah rekening" }),
    );
    expect(voided.ok).toBe(true);

    const payment = supplierPaymentRows[0];
    expect(payment.status).toBe("VOIDED");
    expect(payment.voidReason).toBe("Transfer salah rekening");

    const reversal = journalEntryRows.find(
      (row) => row.sourceType === "SUPPLIER_PAYMENT_VOID",
    );
    expect(reversal).toBeDefined();

    // Outstanding restored: only POSTED payments count.
    const payables = await getReceiptPayableInfo(fakeInventoryPrisma as never, "co-a", [
      RECEIPT,
    ]);
    expect(payables.get(RECEIPT)!.paidAmount.toString()).toBe("0");
    expect(payables.get(RECEIPT)!.outstanding.toString()).toBe("100000");

    const again = await voidSupplierPaymentAction(
      undefined,
      fd({ paymentId, reason: "Lagi" }),
    );
    expect(again.ok).toBe(false);
    expect(
      journalEntryRows.filter((row) => row.sourceType === "SUPPLIER_PAYMENT_VOID"),
    ).toHaveLength(1);
  });
});

describe("cancelSupplierPaymentAction", () => {
  it("cancels a draft and rejects posted payments", async () => {
    await createSupplierPaymentAction(
      undefined,
      paymentForm([{ receiptId: RECEIPT, amount: 10000 }]),
    );
    const paymentId = supplierPaymentRows[0].id;
    const ok = await cancelSupplierPaymentAction(
      undefined,
      fd({ paymentId }),
    );
    expect(ok.ok).toBe(true);
    expect(supplierPaymentRows[0].status).toBe("CANCELLED");

    supplierPaymentRows.push(
      makeSupplierPayment({
        id: "aaaaaaaa-0000-4000-8000-0000000000aa",
        companyId: "co-a",
        paymentNumber: "SP-20260201-0002",
        supplierId: SUPPLIER,
        status: "POSTED",
        postedAt: new Date(),
      }),
    );
    supplierPaymentAllocationRows.push(
      makeSupplierPaymentAllocation({
        id: "bbbbbbbb-0000-4000-8000-0000000000bb",
        companyId: "co-a",
        paymentId: "aaaaaaaa-0000-4000-8000-0000000000aa",
        receiptId: RECEIPT,
        amount: new Prisma.Decimal(5000),
      }),
    );
    const bad = await cancelSupplierPaymentAction(
      undefined,
      fd({ paymentId: "aaaaaaaa-0000-4000-8000-0000000000aa" }),
    );
    expect(bad.ok).toBe(false);
  });
});

describe("updateSupplierPaymentAction", () => {
  it("replaces draft allocations wholesale", async () => {
    await createSupplierPaymentAction(
      undefined,
      paymentForm([{ receiptId: RECEIPT, amount: 40000 }]),
    );
    const paymentId = supplierPaymentRows[0].id;
    const updated = await updateSupplierPaymentAction(
      undefined,
      fd({
        paymentId,
        supplierId: SUPPLIER,
        paymentDate: "2026-02-03",
        paymentMethod: "BANK_TRANSFER",
        allocations: JSON.stringify([
          { receiptId: RECEIPT, amount: 10000 },
          { receiptId: RECEIPT_2, amount: 5000 },
        ]),
      }),
    );
    expect(updated.ok).toBe(true);
    expect(supplierPaymentRows[0].amount.toString()).toBe("15000");
    expect(supplierPaymentRows[0].paymentMethod).toBe("BANK_TRANSFER");
    expect(supplierPaymentAllocationRows).toHaveLength(2);
  });
});

describe("RBAC", () => {
  it("requires supplierPayments.manage permission", async () => {
    await createSupplierPaymentAction(
      undefined,
      paymentForm([{ receiptId: RECEIPT, amount: 1000 }]),
    );
    expect(requireActionUserMock).toHaveBeenCalledWith("supplierPayments.manage");
  });
});
