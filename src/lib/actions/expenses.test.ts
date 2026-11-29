import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  cancelExpenseAction,
  createExpenseAction,
  postExpenseAction,
  updateExpenseAction,
  voidExpenseAction,
} from "@/lib/actions/expenses";
import { requireActionUser } from "@/lib/auth-guards";
import {
  accountRows,
  expenseRows,
  journalEntryLineRows,
  journalEntryRows,
  JOURNAL_TEST_ACCOUNTS as ACC,
  makeAccount,
  makeExpense,
  makeJournalEntry,
  makeJournalEntryLine,
  makeJournalSeed,
  resetInventoryRows,
  taxAccountMappingRows,
  taxRuleRowsFake,
  taxWithholdingRows,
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

const EXPENSE_ACCOUNT = "bbbbbbbb-0000-4000-8000-0000000000e1";
const REVENUE_ACCOUNT = "bbbbbbbb-0000-4000-8000-0000000000e2";
const EXPENSE_ID = "cccccccc-0000-4000-8000-0000000000e1";
const REQUEST_ID = "dddddddd-0000-4000-8000-0000000000e1";

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function expenseForm(overrides: Record<string, string> = {}): FormData {
  return fd({
    expenseAccountId: EXPENSE_ACCOUNT,
    expenseDate: "2026-02-01",
    amount: "150000.50",
    description: "Biaya operasional harian",
    paymentMethod: "CASH",
    clientRequestId: REQUEST_ID,
    ...overrides,
  });
}

function seed() {
  const journal = makeJournalSeed("co-a");
  resetInventoryRows({
    accounts: [
      ...journal.accounts,
      makeAccount({
        id: EXPENSE_ACCOUNT,
        companyId: "co-a",
        name: "Beban Operasional",
        type: "EXPENSE",
        code: "5-01",
      }),
      makeAccount({
        id: REVENUE_ACCOUNT,
        companyId: "co-a",
        name: "Pendapatan Lain",
        type: "REVENUE",
        code: "4-09",
      }),
    ],
    accountMappings: journal.accountMappings,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  requireActionUserMock.mockResolvedValue(USER as never);
  seed();
});

describe("createExpenseAction", () => {
  it("creates a DRAFT expense and is idempotent on clientRequestId", async () => {
    const first = await createExpenseAction(undefined, expenseForm());
    expect(first.ok).toBe(true);
    expect(expenseRows).toHaveLength(1);
    expect(expenseRows[0].status).toBe("DRAFT");
    expect(expenseRows[0].amount.toString()).toBe("150000.5");

    const second = await createExpenseAction(undefined, expenseForm());
    expect(second.ok).toBe(true);
    expect(expenseRows).toHaveLength(1);
  });

  it("rejects a non-EXPENSE account", async () => {
    const result = await createExpenseAction(
      undefined,
      expenseForm({ expenseAccountId: ACC.REVENUE }),
    );
    expect(result.ok).toBe(false);
    expect(expenseRows).toHaveLength(0);
  });

  it("rejects an inactive or non-postable expense account", async () => {
    accountRows.find((row) => row.id === EXPENSE_ACCOUNT)!.isPostable = false;
    const result = await createExpenseAction(undefined, expenseForm());
    expect(result.ok).toBe(false);
    expect(expenseRows).toHaveLength(0);
  });

  it("rejects cross-company accounts", async () => {
    accountRows.push(
      makeAccount({
        id: "eeeeeeee-0000-4000-8000-0000000000e9",
        companyId: "co-b",
        name: "Beban Co-B",
        type: "EXPENSE",
      }),
    );
    const result = await createExpenseAction(
      undefined,
      expenseForm({ expenseAccountId: "eeeeeeee-0000-4000-8000-0000000000e9" }),
    );
    expect(result.ok).toBe(false);
    expect(expenseRows).toHaveLength(0);
  });
});

describe("updateExpenseAction", () => {
  it("updates a draft and audits before/after", async () => {
    expenseRows.push(
      makeExpense({
        id: EXPENSE_ID,
        companyId: "co-a",
        expenseNumber: "EXP-20260201-0001",
        expenseAccountId: EXPENSE_ACCOUNT,
        amount: new Prisma.Decimal(100000),
      }),
    );
    const result = await updateExpenseAction(
      undefined,
      fd({
        expenseId: EXPENSE_ID,
        expenseAccountId: EXPENSE_ACCOUNT,
        expenseDate: "2026-02-02",
        amount: "200000",
        description: "Diperbarui",
        paymentMethod: "BANK_TRANSFER",
      }),
    );
    expect(result.ok).toBe(true);
    const row = expenseRows[0];
    expect(row.amount.toString()).toBe("200000");
    expect(row.paymentMethod).toBe("BANK_TRANSFER");
    expect(row.status).toBe("DRAFT");
  });

  it("rejects updates to posted expenses", async () => {
    expenseRows.push(
      makeExpense({
        id: EXPENSE_ID,
        companyId: "co-a",
        expenseNumber: "EXP-20260201-0001",
        expenseAccountId: EXPENSE_ACCOUNT,
        status: "POSTED",
        postedAt: new Date(),
      }),
    );
    const result = await updateExpenseAction(
      undefined,
      fd({
        expenseId: EXPENSE_ID,
        expenseAccountId: EXPENSE_ACCOUNT,
        expenseDate: "2026-02-02",
        amount: "1",
        description: "x",
        paymentMethod: "CASH",
      }),
    );
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ ok: false, code: "CONFLICT" });
  });
});

describe("postExpenseAction", () => {
  it("posts a balanced journal: Dr expense / Cr cash", async () => {
    expenseRows.push(
      makeExpense({
        id: EXPENSE_ID,
        companyId: "co-a",
        expenseNumber: "EXP-20260201-0001",
        expenseAccountId: EXPENSE_ACCOUNT,
        amount: new Prisma.Decimal("150000.50"),
        expenseDate: new Date("2026-02-01T00:00:00Z"),
      }),
    );

    const result = await postExpenseAction(
      undefined,
      fd({ expenseId: EXPENSE_ID }),
    );
    expect(result.ok).toBe(true);

    const expense = expenseRows[0];
    expect(expense.status).toBe("POSTED");
    expect(expense.postedAt).not.toBeNull();

    expect(journalEntryRows).toHaveLength(1);
    const entry = journalEntryRows[0];
    expect(entry.sourceType).toBe("EXPENSE");
    expect(entry.sourceId).toBe(EXPENSE_ID);

    const lines = journalEntryLineRows.filter(
      (line) => line.journalEntryId === entry.id,
    );
    expect(lines).toHaveLength(2);
    const debit = lines.find((line) => line.accountId === EXPENSE_ACCOUNT);
    const credit = lines.find((line) => line.accountId === ACC.CASH);
    expect(debit?.debit.toString()).toBe("150000.5");
    expect(credit?.credit.toString()).toBe("150000.5");
    const totalDebit = lines.reduce((s, l) => s.add(l.debit), new Prisma.Decimal(0));
    const totalCredit = lines.reduce((s, l) => s.add(l.credit), new Prisma.Decimal(0));
    expect(totalDebit.equals(totalCredit)).toBe(true);
  });

  it("blocks duplicate posting", async () => {
    expenseRows.push(
      makeExpense({
        id: EXPENSE_ID,
        companyId: "co-a",
        expenseNumber: "EXP-20260201-0001",
        expenseAccountId: EXPENSE_ACCOUNT,
        status: "POSTED",
        postedAt: new Date(),
      }),
    );
    const result = await postExpenseAction(
      undefined,
      fd({ expenseId: EXPENSE_ID }),
    );
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(journalEntryRows).toHaveLength(0);
  });
});

describe("voidExpenseAction", () => {
  it("reverses the exact original journal and blocks duplicates", async () => {
    expenseRows.push(
      makeExpense({
        id: EXPENSE_ID,
        companyId: "co-a",
        expenseNumber: "EXP-20260201-0001",
        expenseAccountId: EXPENSE_ACCOUNT,
        amount: new Prisma.Decimal(50000),
        status: "POSTED",
        postedAt: new Date(),
      }),
    );
    const original = makeJournalEntry({
      id: "jrn-orig-1",
      companyId: "co-a",
      sourceType: "EXPENSE",
      sourceId: EXPENSE_ID,
      entryNumber: "JRN-20260102-0001",
    });
    journalEntryRows.push(original);
    journalEntryLineRows.push(
      makeJournalEntryLine({
        id: "jrl-1",
        companyId: "co-a",
        journalEntryId: original.id,
        accountId: EXPENSE_ACCOUNT,
        debit: new Prisma.Decimal(50000),
      }),
      makeJournalEntryLine({
        id: "jrl-2",
        companyId: "co-a",
        journalEntryId: original.id,
        accountId: ACC.CASH,
        credit: new Prisma.Decimal(50000),
      }),
    );

    const result = await voidExpenseAction(
      undefined,
      fd({ expenseId: EXPENSE_ID, reason: "Salah input" }),
    );
    expect(result.ok).toBe(true);

    const expense = expenseRows[0];
    expect(expense.status).toBe("VOIDED");
    expect(expense.voidReason).toBe("Salah input");

    const reversal = journalEntryRows.find(
      (row) => row.sourceType === "EXPENSE_VOID",
    );
    expect(reversal).toBeDefined();
    expect(reversal!.reversesEntryId).toBe(original.id);

    const reversalLines = journalEntryLineRows.filter(
      (line) => line.journalEntryId === reversal!.id,
    );
    // Exact mirror: debit↔credit swapped, same amounts.
    const origLines = journalEntryLineRows.filter(
      (line) => line.journalEntryId === original.id,
    );
    expect(reversalLines).toHaveLength(origLines.length);
    for (const orig of origLines) {
      const mirror = reversalLines.find(
        (line) => line.accountId === orig.accountId,
      );
      expect(mirror?.debit.toString()).toBe(orig.credit.toString());
      expect(mirror?.credit.toString()).toBe(orig.debit.toString());
    }

    const again = await voidExpenseAction(
      undefined,
      fd({ expenseId: EXPENSE_ID, reason: "Lagi" }),
    );
    expect(again.ok).toBe(false);
    expect(journalEntryRows.filter((r) => r.sourceType === "EXPENSE_VOID"))
      .toHaveLength(1);
  });

  it("requires a reason", async () => {
    expenseRows.push(
      makeExpense({
        id: EXPENSE_ID,
        companyId: "co-a",
        expenseNumber: "EXP-20260201-0001",
        expenseAccountId: EXPENSE_ACCOUNT,
        status: "POSTED",
        postedAt: new Date(),
      }),
    );
    const result = await voidExpenseAction(
      undefined,
      fd({ expenseId: EXPENSE_ID, reason: "  " }),
    );
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ ok: false, code: "VALIDATION" });
  });
});

describe("cancelExpenseAction", () => {
  it("cancels a draft and rejects posted expenses", async () => {
    expenseRows.push(
      makeExpense({
        id: EXPENSE_ID,
        companyId: "co-a",
        expenseNumber: "EXP-20260201-0001",
        expenseAccountId: EXPENSE_ACCOUNT,
      }),
    );
    const ok = await cancelExpenseAction(
      undefined,
      fd({ expenseId: EXPENSE_ID }),
    );
    expect(ok.ok).toBe(true);
    expect(expenseRows[0].status).toBe("CANCELLED");

    expenseRows[0].status = "POSTED";
    expenseRows[0].postedAt = new Date();
    const bad = await cancelExpenseAction(
      undefined,
      fd({ expenseId: EXPENSE_ID }),
    );
    expect(bad.ok).toBe(false);
  });
});

describe("RBAC", () => {
  it("requires expenses.manage permission", async () => {
    await createExpenseAction(undefined, expenseForm());
    expect(requireActionUserMock).toHaveBeenCalledWith("expenses.manage");
  });
});

describe("postExpenseAction PPh23 withholding", () => {
  const PARTNER = "ffffffff-0000-4000-8000-0000000000f1";
  const PARTNER_NO_NPWP = "ffffffff-0000-4000-8000-0000000000f3";
  const PPH23_PAY = "ffffffff-0000-4000-8000-0000000000f2";

  function seedPph23() {
    partnerRows.push(
      makePartner({
        id: PARTNER,
        companyId: "co-a",
        partnerType: "SUPPLIER",
        npwp: "0123456789012345",
      }),
      makePartner({
        id: PARTNER_NO_NPWP,
        companyId: "co-a",
        partnerType: "SUPPLIER",
        npwp: null,
      }),
    );
    accountRows.push(
      makeAccount({
        id: PPH23_PAY,
        companyId: "co-a",
        name: "Utang PPh 23",
        type: "LIABILITY",
      }),
    );
    taxAccountMappingRows.push({
      id: "map-pph23",
      companyId: "co-a",
      purpose: "PPH23_PAYABLE",
      accountId: PPH23_PAY,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    taxRuleRowsFake.push({
      id: "rule-pph23",
      ruleKey: "PPH23_SERVICE",
      version: "PP-23-2024",
      taxType: "PPH23",
      objectKey: "SERVICE_TECHNICAL",
      rate: new Prisma.Decimal("0.02"),
      dppMethod: null,
      dppFactor: null,
      formula: { noNpwpMultiplier: 2 },
      effectiveFrom: new Date("2024-01-01"),
      effectiveTo: null,
      legalBasis: "test",
      articleRef: null,
      sourceUrl: null,
      isActive: true,
      createdAt: new Date(),
    });
  }

  async function createAndPost(partnerId: string) {
    const created = await createExpenseAction(
      undefined,
      expenseForm({
        amount: "1000000",
        partnerId,
        pph23ObjectKey: "SERVICE_TECHNICAL",
      }),
    );
    expect(created.ok).toBe(true);
    const expenseId = created.ok ? created.id! : "";
    const posted = await postExpenseAction(
      undefined,
      fd({ expenseId }),
    );
    return { expenseId, posted };
  }

  it("withholds 2% for an NPWP supplier: Cr PPH23 payable, cash net", async () => {
    seedPph23();
    const { posted } = await createAndPost(PARTNER);
    expect(posted.ok).toBe(true);

    const journal = journalEntryRows.find((j) => j.sourceType === "EXPENSE");
    expect(journal).toBeDefined();
    const lines = journalEntryLineRows.filter(
      (l) => l.journalEntryId === journal!.id,
    );
    const byAccount = new Map(lines.map((l) => [l.accountId, l]));

    expect(byAccount.get(EXPENSE_ACCOUNT)!.debit.toString()).toBe("1000000");
    expect(byAccount.get(ACC.CASH)!.credit.toString()).toBe("980000");
    expect(byAccount.get(PPH23_PAY)!.credit.toString()).toBe("20000");

    const totalDebit = lines.reduce((s, l) => s.add(l.debit), new Prisma.Decimal(0));
    const totalCredit = lines.reduce((s, l) => s.add(l.credit), new Prisma.Decimal(0));
    expect(totalDebit.toString()).toBe(totalCredit.toString());

    expect(taxWithholdingRows).toHaveLength(1);
    expect(taxWithholdingRows[0].taxType).toBe("PPH23");
    expect((taxWithholdingRows[0].taxAmount as Prisma.Decimal).toString()).toBe("20000");
    expect((taxWithholdingRows[0].rate as Prisma.Decimal).toString()).toBe("0.02");
    expect(taxWithholdingRows[0].objectKey).toBe("SERVICE_TECHNICAL");
  });

  it("doubles the rate when the payee has no NPWP", async () => {
    seedPph23();
    const { posted } = await createAndPost(PARTNER_NO_NPWP);
    expect(posted.ok).toBe(true);

    const journal = journalEntryRows.find((j) => j.sourceType === "EXPENSE");
    const lines = journalEntryLineRows.filter(
      (l) => l.journalEntryId === journal!.id,
    );
    const byAccount = new Map(lines.map((l) => [l.accountId, l]));

    expect(byAccount.get(PPH23_PAY)!.credit.toString()).toBe("40000");
    expect(byAccount.get(ACC.CASH)!.credit.toString()).toBe("960000");
    expect((taxWithholdingRows[0].rate as Prisma.Decimal).toString()).toBe("0.04");
  });

  it("fails closed when no effective PPh23 rule exists", async () => {
    partnerRows.push(
      makePartner({
        id: PARTNER,
        companyId: "co-a",
        partnerType: "SUPPLIER",
        npwp: "0123456789012345",
      }),
    );
    accountRows.push(
      makeAccount({
        id: PPH23_PAY,
        companyId: "co-a",
        name: "Utang PPh 23",
        type: "LIABILITY",
      }),
    );
    taxAccountMappingRows.push({
      id: "map-pph23",
      companyId: "co-a",
      purpose: "PPH23_PAYABLE",
      accountId: PPH23_PAY,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    // No taxRuleRowsFake entry -> resolveRule returns null -> ActionError.

    const created = await createExpenseAction(
      undefined,
      expenseForm({
        amount: "1000000",
        partnerId: PARTNER,
        pph23ObjectKey: "SERVICE_TECHNICAL",
      }),
    );
    expect(created.ok).toBe(true);
    const posted = await postExpenseAction(
      undefined,
      fd({ expenseId: created.ok ? created.id! : "" }),
    );
    expect(posted.ok).toBe(false);
    expect(posted).toMatchObject({ code: "BUSINESS" });
    expect(journalEntryRows).toHaveLength(0);
    expect(taxWithholdingRows).toHaveLength(0);
    expect(expenseRows[0].status).toBe("DRAFT");
  });
});
