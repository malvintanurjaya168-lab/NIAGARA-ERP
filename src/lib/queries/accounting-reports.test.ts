import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  getGeneralLedger,
  getTrialBalance,
} from "@/lib/queries/accounting-reports";
import {
  accountRows,
  journalEntryLineRows,
  journalEntryRows,
  JOURNAL_TEST_ACCOUNTS as ACC,
  makeAccount,
  makeJournalEntry,
  makeJournalEntryLine,
  makeJournalSeed,
  resetInventoryRows,
} from "@/test-utils/fake-inventory";

vi.mock("@/lib/prisma", async () => {
  const { fakeInventoryPrisma } = await import("@/test-utils/fake-inventory");
  return { prisma: fakeInventoryPrisma };
});

const EQUITY = "aaaaaaaa-0000-4000-8000-0000000000e1";

function seed() {
  const journal = makeJournalSeed("co-a");
  journal.accounts.push(
    makeAccount({
      id: EQUITY,
      companyId: "co-a",
      name: "Modal Pemilik",
      type: "EQUITY",
      code: "3-1000",
    }),
  );
  resetInventoryRows({
    accounts: journal.accounts,
    accountMappings: journal.accountMappings,
  });

  // J1 — opening balance at cutover: Dr Kas 1.000.000 / Cr Utang 1.000.000
  const j1 = makeJournalEntry({
    id: "jrn-ob-1",
    companyId: "co-a",
    sourceType: "OPENING_BALANCE",
    sourceId: "ob-1",
    entryNumber: "JRN-20260101-0001",
    entryDate: new Date("2026-01-01T00:00:00Z"),
    createdAt: new Date("2026-01-01T01:00:00Z"),
  });
  journalEntryRows.push(j1);
  journalEntryLineRows.push(
    makeJournalEntryLine({
      id: "jrl-ob-dr",
      companyId: "co-a",
      journalEntryId: j1.id,
      accountId: ACC.CASH,
      debit: new Prisma.Decimal(1000000),
    }),
    makeJournalEntryLine({
      id: "jrl-ob-cr",
      companyId: "co-a",
      journalEntryId: j1.id,
      accountId: ACC.PAYABLE,
      credit: new Prisma.Decimal(1000000),
    }),
  );

  // J2 — sale: Dr Kas 500.000 / Cr Pendapatan 500.000
  const j2 = makeJournalEntry({
    id: "jrn-sale-1",
    companyId: "co-a",
    sourceType: "SALE",
    sourceId: "sale-1",
    entryNumber: "JRN-20260115-0001",
    entryDate: new Date("2026-01-15T00:00:00Z"),
    createdAt: new Date("2026-01-15T01:00:00Z"),
  });
  journalEntryRows.push(j2);
  journalEntryLineRows.push(
    makeJournalEntryLine({
      id: "jrl-sale-dr",
      companyId: "co-a",
      journalEntryId: j2.id,
      accountId: ACC.CASH,
      debit: new Prisma.Decimal(500000),
    }),
    makeJournalEntryLine({
      id: "jrl-sale-cr",
      companyId: "co-a",
      journalEntryId: j2.id,
      accountId: ACC.REVENUE,
      credit: new Prisma.Decimal(500000),
    }),
  );

  // J3 — void reversal of J2: Dr Pendapatan / Cr Kas (mirror)
  const j3 = makeJournalEntry({
    id: "jrn-void-1",
    companyId: "co-a",
    sourceType: "SALE_VOID",
    sourceId: "sale-1",
    entryNumber: "JRN-20260120-0001",
    entryDate: new Date("2026-01-20T00:00:00Z"),
    createdAt: new Date("2026-01-20T01:00:00Z"),
    reversesEntryId: j2.id,
  });
  journalEntryRows.push(j3);
  journalEntryLineRows.push(
    makeJournalEntryLine({
      id: "jrl-void-dr",
      companyId: "co-a",
      journalEntryId: j3.id,
      accountId: ACC.REVENUE,
      debit: new Prisma.Decimal(500000),
    }),
    makeJournalEntryLine({
      id: "jrl-void-cr",
      companyId: "co-a",
      journalEntryId: j3.id,
      accountId: ACC.CASH,
      credit: new Prisma.Decimal(500000),
    }),
  );

  // J4 — same-date pair on EQUITY to verify deterministic ordering
  const j4a = makeJournalEntry({
    id: "jrn-eq-a",
    companyId: "co-a",
    sourceType: "EXPENSE",
    sourceId: "exp-1",
    entryNumber: "JRN-20260125-0001",
    entryDate: new Date("2026-01-25T00:00:00Z"),
    createdAt: new Date("2026-01-25T01:00:00Z"),
  });
  const j4b = makeJournalEntry({
    id: "jrn-eq-b",
    companyId: "co-a",
    sourceType: "EXPENSE",
    sourceId: "exp-2",
    entryNumber: "JRN-20260125-0002",
    entryDate: new Date("2026-01-25T00:00:00Z"),
    createdAt: new Date("2026-01-25T02:00:00Z"),
  });
  journalEntryRows.push(j4a, j4b);
  journalEntryLineRows.push(
    makeJournalEntryLine({
      id: "jrl-eqa",
      companyId: "co-a",
      journalEntryId: j4a.id,
      accountId: EQUITY,
      debit: new Prisma.Decimal(10000),
    }),
    makeJournalEntryLine({
      id: "jrl-eqb",
      companyId: "co-a",
      journalEntryId: j4b.id,
      accountId: EQUITY,
      credit: new Prisma.Decimal(10000),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  seed();
});

describe("getTrialBalance", () => {
  it("splits opening, period, and ending balances correctly", async () => {
    const report = await getTrialBalance({
      companyId: "co-a",
      from: new Date("2026-01-10T00:00:00Z"),
      to: new Date("2026-02-28T00:00:00Z"),
    });

    const cash = report.rows.find((r) => r.accountId === ACC.CASH)!;
    expect(cash.openingDebit).toBe(1000000);
    expect(cash.openingCredit).toBe(0);
    expect(cash.periodDebit).toBe(500000);
    expect(cash.periodCredit).toBe(500000);
    expect(cash.endingDebit).toBe(1000000);
    expect(cash.endingCredit).toBe(0);

    const payable = report.rows.find((r) => r.accountId === ACC.PAYABLE)!;
    expect(payable.openingCredit).toBe(1000000);
    expect(payable.endingCredit).toBe(1000000);

    const revenue = report.rows.find((r) => r.accountId === ACC.REVENUE)!;
    expect(revenue.periodDebit).toBe(500000); // void reversal debit
    expect(revenue.periodCredit).toBe(500000); // original sale credit
    expect(revenue.endingDebit + revenue.endingCredit).toBe(0);

    expect(report.imbalanced).toBe(false);
    expect(report.totals.endingDebit).toBeCloseTo(
      report.totals.endingCredit,
      2,
    );
  });

  it("treats everything as period movement when `from` is omitted", async () => {
    const report = await getTrialBalance({
      companyId: "co-a",
      to: new Date("2026-02-28T00:00:00Z"),
    });
    const cash = report.rows.find((r) => r.accountId === ACC.CASH)!;
    expect(cash.openingDebit).toBe(0);
    expect(cash.periodDebit).toBe(1500000); // 1jt OB + 500rb sale
    expect(cash.periodCredit).toBe(500000); // void reversal
    expect(cash.endingDebit).toBe(1000000);
  });

  it("excludes movements after `to`", async () => {
    const report = await getTrialBalance({
      companyId: "co-a",
      to: new Date("2026-01-10T00:00:00Z"),
    });
    const cash = report.rows.find((r) => r.accountId === ACC.CASH)!;
    expect(cash.endingDebit).toBe(1000000);
    expect(report.rows.find((r) => r.accountId === ACC.REVENUE)).toBeUndefined();
  });

  it("searches by account code or name", async () => {
    const report = await getTrialBalance({
      companyId: "co-a",
      to: new Date("2026-02-28T00:00:00Z"),
      q: "penjualan",
    });
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0].accountId).toBe(ACC.REVENUE);
  });

  it("includes inactive accounts with historical activity", async () => {
    // Deactivate revenue account; it still has journal activity.
    accountRows.find((a) => a.id === ACC.REVENUE)!.isActive = false;
    const report = await getTrialBalance({
      companyId: "co-a",
      to: new Date("2026-02-28T00:00:00Z"),
    });
    const row = report.rows.find((r) => r.accountId === ACC.REVENUE);
    expect(row).toBeDefined();
    expect(row!.isActive).toBe(false);
  });

  it("isolates by company", async () => {
    const report = await getTrialBalance({
      companyId: "co-b",
      to: new Date("2026-02-28T00:00:00Z"),
    });
    expect(report.rows).toHaveLength(0);
    expect(report.imbalanced).toBe(false);
  });
});

describe("getGeneralLedger", () => {
  it("computes opening balance and running balance before pagination", async () => {
    const page1 = await getGeneralLedger({
      companyId: "co-a",
      accountId: ACC.CASH,
      from: new Date("2026-01-10T00:00:00Z"),
      to: new Date("2026-02-28T00:00:00Z"),
      page: 1,
      pageSize: 1,
    });
    expect(page1.openingBalance).toBe(1000000);
    expect(page1.total).toBe(2);
    expect(page1.rows[0].entryNumber).toBe("JRN-20260115-0001");
    expect(page1.rows[0].runningBalance).toBe(1500000);

    const page2 = await getGeneralLedger({
      companyId: "co-a",
      accountId: ACC.CASH,
      from: new Date("2026-01-10T00:00:00Z"),
      to: new Date("2026-02-28T00:00:00Z"),
      page: 2,
      pageSize: 1,
    });
    // Running balance on page 2 continues from page 1 — not reset.
    expect(page2.rows[0].entryNumber).toBe("JRN-20260120-0001");
    expect(page2.rows[0].runningBalance).toBe(1000000);
    expect(page2.closingBalance).toBe(1000000);
  });

  it("orders same-date movements deterministically", async () => {
    const ledger = await getGeneralLedger({
      companyId: "co-a",
      accountId: EQUITY,
      from: new Date("2026-01-24T00:00:00Z"),
      to: new Date("2026-01-26T00:00:00Z"),
    });
    expect(ledger.rows.map((r) => r.entryNumber)).toEqual([
      "JRN-20260125-0001",
      "JRN-20260125-0002",
    ]);
    expect(ledger.rows[0].runningBalance).toBe(-10000); // debit-normal? EQUITY is credit-normal
    expect(ledger.rows[1].runningBalance).toBe(0);
    expect(ledger.closingBalance).toBe(0);
  });

  it("presents credit-normal balances positively", async () => {
    const ledger = await getGeneralLedger({
      companyId: "co-a",
      accountId: ACC.PAYABLE,
      from: new Date("2026-01-10T00:00:00Z"),
      to: new Date("2026-02-28T00:00:00Z"),
    });
    expect(ledger.normalBalance).toBe("credit");
    expect(ledger.openingBalance).toBe(1000000);
    expect(ledger.closingBalance).toBe(1000000);
    expect(ledger.total).toBe(0);
  });

  it("warns when the period predates journal activity", async () => {
    const ledger = await getGeneralLedger({
      companyId: "co-a",
      accountId: ACC.CASH,
      from: new Date("2025-01-01T00:00:00Z"),
      to: new Date("2026-02-28T00:00:00Z"),
    });
    expect(ledger.preLedgerWarning).toBe(true);
  });

  it("filters by journal number, description, or source id", async () => {
    const ledger = await getGeneralLedger({
      companyId: "co-a",
      accountId: ACC.CASH,
      from: new Date("2026-01-10T00:00:00Z"),
      to: new Date("2026-02-28T00:00:00Z"),
      q: "JRN-20260115",
    });
    expect(ledger.total).toBe(1);
    expect(ledger.rows[0].debit).toBe(500000);
  });

  it("returns empty state for an account without activity", async () => {
    const ledger = await getGeneralLedger({
      companyId: "co-a",
      accountId: ACC.COGS,
      from: new Date("2026-01-01T00:00:00Z"),
      to: new Date("2026-02-28T00:00:00Z"),
    });
    expect(ledger.account).not.toBeNull();
    expect(ledger.total).toBe(0);
    expect(ledger.openingBalance).toBe(0);
    expect(ledger.closingBalance).toBe(0);
  });

  it("returns null account for wrong company", async () => {
    const ledger = await getGeneralLedger({
      companyId: "co-b",
      accountId: ACC.CASH,
      from: new Date("2026-01-01T00:00:00Z"),
      to: new Date("2026-02-28T00:00:00Z"),
    });
    expect(ledger.account).toBeNull();
    expect(ledger.total).toBe(0);
  });
});

describe("getGeneralLedger — search-independent balances", () => {
  const GLACC = "aaaaaaaa-0000-4000-8000-0000000000f9";

  function seedSearchScenario() {
    const journal = makeJournalSeed("co-a");
    journal.accounts.push(
      makeAccount({
        id: GLACC,
        companyId: "co-a",
        name: "Akun Uji Saldo",
        type: "ASSET",
        code: "1-9999",
      }),
    );
    resetInventoryRows({
      accounts: journal.accounts,
      accountMappings: journal.accountMappings,
    });

    const entries = [
      { id: "jrn-a", date: "2026-03-01", debit: 100, credit: 0, desc: "Transaction A" },
      { id: "jrn-b", date: "2026-03-02", debit: 0, credit: 30, desc: "Transaction B" },
      { id: "jrn-c", date: "2026-03-03", debit: 20, credit: 0, desc: "Transaction C" },
    ];
    for (const e of entries) {
      const entry = makeJournalEntry({
        id: e.id,
        companyId: "co-a",
        sourceType: "EXPENSE",
        sourceId: e.id,
        entryNumber: `JRN-${e.date.replaceAll("-", "")}-0001`,
        entryDate: new Date(`${e.date}T00:00:00Z`),
        description: e.desc,
      });
      journalEntryRows.push(entry);
      journalEntryLineRows.push(
        makeJournalEntryLine({
          id: `jrl-${e.id}`,
          companyId: "co-a",
          journalEntryId: entry.id,
          accountId: GLACC,
          debit: new Prisma.Decimal(e.debit),
          credit: new Prisma.Decimal(e.credit),
        }),
      );
    }
  }

  it("keeps true running and closing balances under keyword search", async () => {
    seedSearchScenario();
    const ledger = await getGeneralLedger({
      companyId: "co-a",
      accountId: GLACC,
      from: new Date("2026-03-01T00:00:00Z"),
      to: new Date("2026-03-31T00:00:00Z"),
      q: "Transaction B",
    });

    expect(ledger.total).toBe(1);
    expect(ledger.rows).toHaveLength(1);
    expect(ledger.rows[0].entryNumber).toContain("20260302");
    // Running balance reflects A(+100) then B(-30) → 70, not just B alone.
    expect(ledger.rows[0].runningBalance).toBe(70);
    // Closing balance covers the full range including C → 90.
    expect(ledger.closingBalance).toBe(90);
    expect(ledger.openingBalance).toBe(0);
  });

  it("does not change balances across pagination", async () => {
    seedSearchScenario();
    const page2 = await getGeneralLedger({
      companyId: "co-a",
      accountId: GLACC,
      from: new Date("2026-03-01T00:00:00Z"),
      to: new Date("2026-03-31T00:00:00Z"),
      page: 2,
      pageSize: 2,
    });
    expect(page2.rows).toHaveLength(1);
    expect(page2.rows[0].entryNumber).toContain("20260303");
    expect(page2.rows[0].runningBalance).toBe(90);
    expect(page2.closingBalance).toBe(90);
  });

  it("computes opening balance independent of keyword search", async () => {
    seedSearchScenario();
    const ledger = await getGeneralLedger({
      companyId: "co-a",
      accountId: GLACC,
      from: new Date("2026-03-02T00:00:00Z"),
      to: new Date("2026-03-31T00:00:00Z"),
      q: "Transaction B",
    });
    // Opening = Transaction A only = 100, regardless of the search filter.
    expect(ledger.openingBalance).toBe(100);
    expect(ledger.rows[0].runningBalance).toBe(70);
    expect(ledger.closingBalance).toBe(90);
  });
});
