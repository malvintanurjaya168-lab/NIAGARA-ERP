import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  getBalanceSheet,
  getCalkDisclosures,
  getIncomeStatement,
} from "@/lib/queries/financial-statements";
import {
  accountRows,
  journalEntryLineRows,
  journalEntryRows,
  makeAccount,
  makeJournalEntry,
  makeJournalEntryLine,
  resetInventoryRows,
  statementMappingRows,
} from "@/test-utils/fake-inventory";

vi.mock("@/lib/prisma", async () => {
  const { fakeInventoryPrisma } = await import("@/test-utils/fake-inventory");
  return { prisma: fakeInventoryPrisma };
});

const CO = "co-a";
const IDS = {
  CASH: "aaaaaaaa-0000-4000-8000-0000000000d1",
  INVENTORY: "aaaaaaaa-0000-4000-8000-0000000000d2",
  PAYABLE: "aaaaaaaa-0000-4000-8000-0000000000d3",
  REVENUE: "aaaaaaaa-0000-4000-8000-0000000000d4",
  COGS: "aaaaaaaa-0000-4000-8000-0000000000d5",
  EQUITY: "aaaaaaaa-0000-4000-8000-0000000000d6",
  OTHER_ASSET: "aaaaaaaa-0000-4000-8000-0000000000d7",
  REVENUE_OTHER: "aaaaaaaa-0000-4000-8000-0000000000d8",
  ADMIN: "aaaaaaaa-0000-4000-8000-0000000000d9",
  UNMAPPED_REV: "aaaaaaaa-0000-4000-8000-0000000000da",
} as const;

function addJournal(
  id: string,
  entryDate: string,
  lines: [accountId: string, debit: number, credit: number][],
  sourceType = "SALE",
) {
  const entry = makeJournalEntry({
    id,
    companyId: CO,
    sourceType,
    sourceId: id,
    entryNumber: `JRN-${id}`,
    entryDate: new Date(`${entryDate}T00:00:00Z`),
    createdAt: new Date(`${entryDate}T01:00:00Z`),
  });
  journalEntryRows.push(entry);
  lines.forEach(([accountId, debit, credit], i) => {
    journalEntryLineRows.push(
      makeJournalEntryLine({
        id: `${id}-l${i}`,
        companyId: CO,
        journalEntryId: entry.id,
        accountId,
        debit: new Prisma.Decimal(debit),
        credit: new Prisma.Decimal(credit),
      }),
    );
  });
}

function map(accountId: string, statementLine: string) {
  statementMappingRows.push({
    id: `map-${accountId}`,
    companyId: CO,
    accountId,
    statementLine,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

describe("getBalanceSheet", () => {
  it("classifies mapped accounts and reports imbalance for unmapped balances", async () => {
    resetInventoryRows();
    accountRows.push(
      makeAccount({ id: IDS.CASH, companyId: CO, code: "1-1000", name: "Kas", type: "ASSET" }),
      makeAccount({ id: IDS.INVENTORY, companyId: CO, code: "1-1100", name: "Persediaan", type: "ASSET" }),
      makeAccount({ id: IDS.PAYABLE, companyId: CO, code: "2-1000", name: "Utang Usaha", type: "LIABILITY" }),
      makeAccount({ id: IDS.REVENUE, companyId: CO, code: "4-1000", name: "Pendapatan Usaha", type: "REVENUE" }),
      makeAccount({ id: IDS.COGS, companyId: CO, code: "5-1000", name: "Beban Pokok Penjualan", type: "EXPENSE" }),
      makeAccount({ id: IDS.EQUITY, companyId: CO, code: "3-1000", name: "Modal Pemilik", type: "EQUITY" }),
      makeAccount({ id: IDS.OTHER_ASSET, companyId: CO, code: "1-1900", name: "Aset Lain-lain", type: "ASSET" }),
    );

    addJournal("jrn-ob", "2026-01-01", [
      [IDS.CASH, 1000000, 0],
      [IDS.PAYABLE, 0, 1000000],
    ], "OPENING_BALANCE");
    addJournal("jrn-sale", "2026-02-01", [
      [IDS.CASH, 500000, 0],
      [IDS.REVENUE, 0, 500000],
    ]);
    addJournal("jrn-cogs", "2026-02-01", [
      [IDS.COGS, 200000, 0],
      [IDS.CASH, 0, 200000],
    ], "EXPENSE");
    addJournal("jrn-other", "2026-02-05", [
      [IDS.OTHER_ASSET, 50000, 0],
      [IDS.CASH, 0, 50000],
    ], "EXPENSE");

    map(IDS.CASH, "BS_CASH");
    map(IDS.INVENTORY, "BS_INVENTORY");
    map(IDS.PAYABLE, "BS_TRADE_PAYABLE");
    map(IDS.EQUITY, "BS_EQUITY_CAPITAL");
    map(IDS.REVENUE, "IS_REVENUE_OPERATING");
    map(IDS.COGS, "IS_COGS");

    const report = await getBalanceSheet(
      CO,
      new Date("2026-12-31T00:00:00Z"),
      { fiscalYearStartMonth: 1 },
    );

    expect(report.totalAssets).toBeCloseTo(1250000, 2);
    expect(report.totalLiabilities).toBeCloseTo(1000000, 2);
    expect(report.currentYearEarnings).toBeCloseTo(300000, 2);
    expect(report.totalEquity).toBeCloseTo(300000, 2);
    expect(report.totalLiabilitiesAndEquity).toBeCloseTo(1300000, 2);
    // Unmapped OTHER_ASSET (50.000) is excluded → imbalance is surfaced, never forced.
    expect(report.imbalanced).toBe(true);
    expect(report.difference).toBeCloseTo(-50000, 2);
    expect(
      report.completeness.unmappedWithBalance.map((a) => a.accountId),
    ).toContain(IDS.OTHER_ASSET);
    // Prior period predates the first journal → comparison unavailable.
    expect(report.priorUnavailable).toBe(true);
    expect(report.prior).toBeNull();
  });

  it("balances once every balance-bearing account is mapped", async () => {
    resetInventoryRows();
    accountRows.push(
      makeAccount({ id: IDS.CASH, companyId: CO, code: "1-1000", name: "Kas", type: "ASSET" }),
      makeAccount({ id: IDS.PAYABLE, companyId: CO, code: "2-1000", name: "Utang Usaha", type: "LIABILITY" }),
      makeAccount({ id: IDS.REVENUE, companyId: CO, code: "4-1000", name: "Pendapatan Usaha", type: "REVENUE" }),
      makeAccount({ id: IDS.EQUITY, companyId: CO, code: "3-1000", name: "Modal Pemilik", type: "EQUITY" }),
    );
    addJournal("jrn-ob", "2026-01-01", [
      [IDS.CASH, 1000000, 0],
      [IDS.PAYABLE, 0, 1000000],
    ], "OPENING_BALANCE");
    addJournal("jrn-sale", "2026-02-01", [
      [IDS.CASH, 500000, 0],
      [IDS.REVENUE, 0, 500000],
    ]);

    map(IDS.CASH, "BS_CASH");
    map(IDS.PAYABLE, "BS_TRADE_PAYABLE");
    map(IDS.EQUITY, "BS_EQUITY_CAPITAL");
    map(IDS.REVENUE, "IS_REVENUE_OPERATING");

    const report = await getBalanceSheet(
      CO,
      new Date("2026-12-31T00:00:00Z"),
      { fiscalYearStartMonth: 1 },
    );

    // Kas 1.5jt = Utang 1jt + laba berjalan 500k → balanced.
    expect(report.totalAssets).toBeCloseTo(1500000, 2);
    expect(report.totalLiabilitiesAndEquity).toBeCloseTo(1500000, 2);
    expect(report.difference).toBeCloseTo(0, 2);
    expect(report.imbalanced).toBe(false);
  });

  it("provides prior-period totals when ledger coverage reaches back", async () => {
    resetInventoryRows();
    accountRows.push(
      makeAccount({ id: IDS.CASH, companyId: CO, code: "1-1000", name: "Kas", type: "ASSET" }),
      makeAccount({ id: IDS.PAYABLE, companyId: CO, code: "2-1000", name: "Utang Usaha", type: "LIABILITY" }),
      makeAccount({ id: IDS.REVENUE, companyId: CO, code: "4-1000", name: "Pendapatan Usaha", type: "REVENUE" }),
      makeAccount({ id: IDS.EQUITY, companyId: CO, code: "3-1000", name: "Modal Pemilik", type: "EQUITY" }),
    );
    addJournal("jrn-ob", "2026-01-01", [
      [IDS.CASH, 1000000, 0],
      [IDS.PAYABLE, 0, 1000000],
    ], "OPENING_BALANCE");
    addJournal("jrn-sale", "2026-02-01", [
      [IDS.CASH, 500000, 0],
      [IDS.REVENUE, 0, 500000],
    ]);
    addJournal("jrn-sale-2027", "2027-02-01", [
      [IDS.CASH, 100000, 0],
      [IDS.REVENUE, 0, 100000],
    ]);

    map(IDS.CASH, "BS_CASH");
    map(IDS.PAYABLE, "BS_TRADE_PAYABLE");
    map(IDS.EQUITY, "BS_EQUITY_CAPITAL");
    map(IDS.REVENUE, "IS_REVENUE_OPERATING");

    const report = await getBalanceSheet(
      CO,
      new Date("2027-12-31T00:00:00Z"),
      { fiscalYearStartMonth: 1 },
    );

    expect(report.priorUnavailable).toBe(false);
    expect(report.priorAsOf).toBe("2026-12-31");
    // Prior column: assets 1.5jt; L+E = 1jt utang + 500k laba ≤ 2026 = 1.5jt.
    expect(report.prior!.totalAssets).toBeCloseTo(1500000, 2);
    expect(report.prior!.totalLiabilitiesAndEquity).toBeCloseTo(1500000, 2);
    // Current: Kas 1.6jt = 1jt + 500k + 100k.
    expect(report.totalAssets).toBeCloseTo(1600000, 2);
    // FY2027 earnings = 100k; prior-years earnings = 500k.
    expect(report.currentYearEarnings).toBeCloseTo(100000, 2);
    expect(report.priorYearsEarnings).toBeCloseTo(500000, 2);
    expect(report.totalEquity).toBeCloseTo(600000, 2);
  });
});

describe("getIncomeStatement", () => {
  it("computes revenue, expense, and net income from posted journals only", async () => {
    resetInventoryRows();
    accountRows.push(
      makeAccount({ id: IDS.CASH, companyId: CO, code: "1-1000", name: "Kas", type: "ASSET" }),
      makeAccount({ id: IDS.REVENUE, companyId: CO, code: "4-1000", name: "Pendapatan Usaha", type: "REVENUE" }),
      makeAccount({ id: IDS.REVENUE_OTHER, companyId: CO, code: "4-2000", name: "Pendapatan Lain", type: "REVENUE" }),
      makeAccount({ id: IDS.COGS, companyId: CO, code: "5-1000", name: "Beban Pokok Penjualan", type: "EXPENSE" }),
      makeAccount({ id: IDS.ADMIN, companyId: CO, code: "5-2000", name: "Beban Admin", type: "EXPENSE" }),
    );
    addJournal("jrn-sale", "2026-02-01", [
      [IDS.CASH, 500000, 0],
      [IDS.REVENUE, 0, 500000],
    ]);
    addJournal("jrn-other-rev", "2026-02-02", [
      [IDS.CASH, 50000, 0],
      [IDS.REVENUE_OTHER, 0, 50000],
    ]);
    addJournal("jrn-cogs", "2026-02-01", [
      [IDS.COGS, 200000, 0],
      [IDS.CASH, 0, 200000],
    ], "EXPENSE");
    addJournal("jrn-admin", "2026-02-03", [
      [IDS.ADMIN, 30000, 0],
      [IDS.CASH, 0, 30000],
    ], "EXPENSE");
    // Reversal of the sale on 2026-03-01 — must net revenue to zero within period.
    addJournal("jrn-void", "2026-03-01", [
      [IDS.REVENUE, 500000, 0],
      [IDS.CASH, 0, 500000],
    ], "SALE_VOID");

    map(IDS.CASH, "BS_CASH");
    map(IDS.REVENUE, "IS_REVENUE_OPERATING");
    map(IDS.REVENUE_OTHER, "IS_REVENUE_OTHER");
    map(IDS.COGS, "IS_COGS");
    map(IDS.ADMIN, "IS_EXPENSE_ADMIN");

    const report = await getIncomeStatement(
      CO,
      new Date("2026-01-01T00:00:00Z"),
      new Date("2026-12-31T00:00:00Z"),
    );

    // Revenue: 500k − 500k (reversal) + 50k = 50k.
    expect(report.totalRevenue).toBeCloseTo(50000, 2);
    // Expense: 200k + 30k = 230k.
    expect(report.totalExpense).toBeCloseTo(230000, 2);
    expect(report.netIncome).toBeCloseTo(-180000, 2);
    const revGroup = report.sections[0].groups.find((g) => g.key === "IS_REVENUE_OPERATING")!;
    expect(revGroup.total).toBeCloseTo(0, 2); // sale + its reversal net to zero
    const cogsGroup = report.sections[1].groups.find((g) => g.key === "IS_COGS")!;
    expect(cogsGroup.total).toBeCloseTo(200000, 2);
    expect(report.unmappedPL).toHaveLength(0);
  });

  it("excludes unmapped P&L accounts and reports them", async () => {
    resetInventoryRows();
    accountRows.push(
      makeAccount({ id: IDS.REVENUE, companyId: CO, code: "4-1000", name: "Pendapatan", type: "REVENUE" }),
      makeAccount({ id: IDS.UNMAPPED_REV, companyId: CO, code: "4-9000", name: "Pendapatan Tak Terpetakan", type: "REVENUE" }),
    );
    addJournal("jrn-sale", "2026-02-01", [
      [IDS.CASH, 500000, 0],
      [IDS.REVENUE, 0, 500000],
    ]);
    addJournal("jrn-x", "2026-02-02", [
      [IDS.CASH, 70000, 0],
      [IDS.UNMAPPED_REV, 0, 70000],
    ]);
    map(IDS.REVENUE, "IS_REVENUE_OPERATING");
    map(IDS.CASH, "BS_CASH");

    const report = await getIncomeStatement(
      CO,
      new Date("2026-01-01T00:00:00Z"),
      new Date("2026-12-31T00:00:00Z"),
    );

    expect(report.totalRevenue).toBeCloseTo(500000, 2);
    expect(report.unmappedPL.map((a) => a.accountId)).toContain(IDS.UNMAPPED_REV);
  });
});

describe("getCalkDisclosures", () => {
  it("aggregates ledger balances per statement line and flags missing data", async () => {
    resetInventoryRows();
    accountRows.push(
      makeAccount({ id: IDS.CASH, companyId: CO, code: "1-1000", name: "Kas", type: "ASSET" }),
      makeAccount({ id: IDS.PAYABLE, companyId: CO, code: "2-1000", name: "Utang Usaha", type: "LIABILITY" }),
      makeAccount({ id: IDS.REVENUE, companyId: CO, code: "4-1000", name: "Pendapatan", type: "REVENUE" }),
    );
    addJournal("jrn-ob", "2026-01-01", [
      [IDS.CASH, 1000000, 0],
      [IDS.PAYABLE, 0, 1000000],
    ], "OPENING_BALANCE");
    addJournal("jrn-sale", "2026-02-01", [
      [IDS.CASH, 500000, 0],
      [IDS.REVENUE, 0, 500000],
    ]);
    map(IDS.CASH, "BS_CASH");
    map(IDS.PAYABLE, "BS_TRADE_PAYABLE");
    map(IDS.REVENUE, "IS_REVENUE_OPERATING");

    const disc = await getCalkDisclosures(CO, new Date("2026-12-31T00:00:00Z"));

    expect(disc.cash.total).toBeCloseTo(1500000, 2);
    expect(disc.cash.balances[0].name).toBe("Kas");
    expect(disc.payables.total).toBeCloseTo(1000000, 2);
    expect(disc.revenue.total).toBeCloseTo(500000, 2);
    // No receivable/inventory accounts mapped → explicit unavailable, not zero-fabrication.
    expect(disc.receivables.unavailable).toBeTruthy();
    expect(disc.receivables.balances).toHaveLength(0);
    // Narrative sections carry no fabricated balances.
    expect(disc.entity.balances).toHaveLength(0);
  });
});
