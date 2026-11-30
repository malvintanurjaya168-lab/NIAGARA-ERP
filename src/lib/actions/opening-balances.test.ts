import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  cancelOpeningBalanceAction,
  createOpeningBalanceAction,
  postOpeningBalanceAction,
  updateOpeningBalanceAction,
  voidOpeningBalanceAction,
} from "@/lib/actions/opening-balances";
import { requireActionUser } from "@/lib/auth-guards";
import {
  auditLogRows,
  journalEntryLineRows,
  journalEntryRows,
  JOURNAL_TEST_ACCOUNTS as ACC,
  makeAccount,
  makeJournalEntry,
  makeJournalEntryLine,
  makeJournalSeed,
  openingBalanceLineRows,
  openingBalanceRows,
  resetInventoryRows,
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
  role: "FINANCE",
  isActive: true,
};

const EQUITY = "aaaaaaaa-0000-4000-8000-0000000000e1";
const REQUEST_ID = "dddddddd-0000-4000-8000-0000000000a1";

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function linesJson(
  lines: { accountId: string; debit?: number; credit?: number }[],
): string {
  return JSON.stringify(
    lines.map((line) => ({
      accountId: line.accountId,
      debit: line.debit ?? 0,
      credit: line.credit ?? 0,
    })),
  );
}

function createForm(
  lines: { accountId: string; debit?: number; credit?: number }[],
  overrides: Record<string, string> = {},
): FormData {
  return fd({
    effectiveDate: "2026-01-01",
    memo: "Cutover",
    lines: linesJson(lines),
    clientRequestId: REQUEST_ID,
    ...overrides,
  });
}

const BALANCED = [
  { accountId: ACC.CASH, debit: 1000000 },
  { accountId: EQUITY, credit: 1000000 },
];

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
}

beforeEach(() => {
  vi.clearAllMocks();
  requireActionUserMock.mockResolvedValue(USER as never);
  seed();
});

describe("createOpeningBalanceAction", () => {
  it("creates a balanced draft with lines", async () => {
    const result = await createOpeningBalanceAction(
      undefined,
      createForm(BALANCED),
    );
    expect(result.ok).toBe(true);
    const row = openingBalanceRows[0];
    expect(row.status).toBe("DRAFT");
    expect(row.balanceNumber).toMatch(/^OB-/);
    expect(openingBalanceLineRows).toHaveLength(2);
    expect(journalEntryRows).toHaveLength(0);
    expect(
      auditLogRows.some((log) => log.action === "CREATE"),
    ).toBe(true);
  });

  it("rejects unbalanced lines", async () => {
    const result = await createOpeningBalanceAction(
      undefined,
      createForm([{ accountId: ACC.CASH, debit: 100 }, { accountId: EQUITY, credit: 50 }]),
    );
    expect(result.ok).toBe(false);
    expect(openingBalanceRows).toHaveLength(0);
  });

  it("rejects a line with both debit and credit", async () => {
    const result = await createOpeningBalanceAction(
      undefined,
      createForm([{ accountId: ACC.CASH, debit: 100, credit: 100 }]),
    );
    expect(result.ok).toBe(false);
  });

  it("rejects duplicate accounts and zero lines", async () => {
    const dup = await createOpeningBalanceAction(
      undefined,
      createForm([
        { accountId: ACC.CASH, debit: 50 },
        { accountId: ACC.CASH, credit: 50 },
      ]),
    );
    expect(dup.ok).toBe(false);

    const zero = await createOpeningBalanceAction(
      undefined,
      createForm([{ accountId: ACC.CASH }]),
    );
    expect(zero.ok).toBe(false);
  });

  it("rejects accounts from another company or non-postable", async () => {
    const other = await createOpeningBalanceAction(
      undefined,
      createForm([
        { accountId: ACC.CASH, debit: 10 },
        { accountId: "bbbbbbbb-0000-4000-8000-0000000000b1", credit: 10 },
      ]),
    );
    expect(other.ok).toBe(false);
  });

  it("is idempotent on clientRequestId", async () => {
    const first = await createOpeningBalanceAction(undefined, createForm(BALANCED));
    const second = await createOpeningBalanceAction(undefined, createForm(BALANCED));
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(openingBalanceRows).toHaveLength(1);
  });

  it("blocks a second draft while one is POSTED", async () => {
    await createOpeningBalanceAction(undefined, createForm(BALANCED));
    await postOpeningBalanceAction(undefined, fd({ balanceId: openingBalanceRows[0].id }));
    const result = await createOpeningBalanceAction(
      undefined,
      createForm(BALANCED, { clientRequestId: "dddddddd-0000-4000-8000-0000000000a2" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("CONFLICT");
  });
});

describe("postOpeningBalanceAction", () => {
  async function createDraft() {
    const result = await createOpeningBalanceAction(undefined, createForm(BALANCED));
    expect(result.ok).toBe(true);
    return openingBalanceRows[0].id;
  }

  it("posts a balanced journal at the effective date", async () => {
    const id = await createDraft();
    const result = await postOpeningBalanceAction(undefined, fd({ balanceId: id }));
    expect(result.ok).toBe(true);

    const balance = openingBalanceRows[0];
    expect(balance.status).toBe("POSTED");
    expect(balance.postedAt).not.toBeNull();

    expect(journalEntryRows).toHaveLength(1);
    const journal = journalEntryRows[0];
    expect(journal.sourceType).toBe("OPENING_BALANCE");
    expect(journal.sourceId).toBe(id);
    expect(journal.entryDate.toISOString().slice(0, 10)).toBe("2026-01-01");
    expect(journalEntryLineRows).toHaveLength(2);
    const cashLine = journalEntryLineRows.find((l) => l.accountId === ACC.CASH)!;
    expect(cashLine.debit.toString()).toBe("1000000");
    expect(cashLine.credit.toString()).toBe("0");
    expect(
      auditLogRows.some((log) => log.action === "POST"),
    ).toBe(true);
  });

  it("cannot post twice", async () => {
    const id = await createDraft();
    await postOpeningBalanceAction(undefined, fd({ balanceId: id }));
    const again = await postOpeningBalanceAction(undefined, fd({ balanceId: id }));
    expect(again.ok).toBe(false);
    expect(journalEntryRows).toHaveLength(1);
  });

  it("cannot post while another balance is POSTED", async () => {
    const id = await createDraft();
    await postOpeningBalanceAction(undefined, fd({ balanceId: id }));

    const second = await createOpeningBalanceAction(
      undefined,
      createForm(BALANCED, { clientRequestId: "dddddddd-0000-4000-8000-0000000000a3" }),
    );
    expect(second.ok).toBe(false); // create blocked while POSTED exists
  });
});

describe("updateOpeningBalanceAction", () => {
  it("updates a draft and audits before/after", async () => {
    await createOpeningBalanceAction(undefined, createForm(BALANCED));
    const id = openingBalanceRows[0].id;

    const result = await updateOpeningBalanceAction(
      undefined,
      fd({
        balanceId: id,
        effectiveDate: "2026-02-01",
        lines: linesJson([
          { accountId: ACC.CASH, debit: 500000 },
          { accountId: ACC.REVENUE, credit: 500000 },
        ]),
      }),
    );
    expect(result.ok).toBe(true);
    expect(openingBalanceLineRows).toHaveLength(2);
    expect(openingBalanceLineRows[0].accountId).toBe(ACC.CASH);
    expect(
      auditLogRows.some((log) => log.action === "UPDATE"),
    ).toBe(true);
  });

  it("rejects updates to posted balances", async () => {
    await createOpeningBalanceAction(undefined, createForm(BALANCED));
    const id = openingBalanceRows[0].id;
    await postOpeningBalanceAction(undefined, fd({ balanceId: id }));
    const result = await updateOpeningBalanceAction(
      undefined,
      fd({
        balanceId: id,
        effectiveDate: "2026-02-01",
        lines: linesJson(BALANCED),
      }),
    );
    expect(result.ok).toBe(false);
  });
});

describe("voidOpeningBalanceAction", () => {
  it("voids a posted balance with an exact reversal journal", async () => {
    await createOpeningBalanceAction(undefined, createForm(BALANCED));
    const id = openingBalanceRows[0].id;
    await postOpeningBalanceAction(undefined, fd({ balanceId: id }));

    const result = await voidOpeningBalanceAction(
      undefined,
      fd({ balanceId: id, reason: "Salah input modal" }),
    );
    expect(result.ok).toBe(true);

    const balance = openingBalanceRows[0];
    expect(balance.status).toBe("VOIDED");
    expect(balance.voidReason).toBe("Salah input modal");

    expect(journalEntryRows).toHaveLength(2);
    const reversal = journalEntryRows.find((j) => j.sourceType === "OPENING_BALANCE_VOID")!;
    expect(reversal.reversesEntryId).toBe(journalEntryRows[0].id);
    expect(reversal.sourceId).toBe(id);

    // Exact mirror: original Dr cash 1.000.000 / Cr equity → reversal swaps.
    const revCash = journalEntryLineRows.find(
      (l) => l.journalEntryId === reversal.id && l.accountId === ACC.CASH,
    )!;
    expect(revCash.debit.toString()).toBe("0");
    expect(revCash.credit.toString()).toBe("1000000");
    expect(
      auditLogRows.some((log) => log.action === "VOID"),
    ).toBe(true);
  });

  it("requires a reason", async () => {
    await createOpeningBalanceAction(undefined, createForm(BALANCED));
    const id = openingBalanceRows[0].id;
    await postOpeningBalanceAction(undefined, fd({ balanceId: id }));
    const result = await voidOpeningBalanceAction(
      undefined,
      fd({ balanceId: id, reason: "" }),
    );
    expect(result.ok).toBe(false);
  });

  it("cannot void a draft", async () => {
    await createOpeningBalanceAction(undefined, createForm(BALANCED));
    const result = await voidOpeningBalanceAction(
      undefined,
      fd({ balanceId: openingBalanceRows[0].id, reason: "test" }),
    );
    expect(result.ok).toBe(false);
  });

  it("allows a replacement opening balance after void", async () => {
    await createOpeningBalanceAction(undefined, createForm(BALANCED));
    const id = openingBalanceRows[0].id;
    await postOpeningBalanceAction(undefined, fd({ balanceId: id }));
    await voidOpeningBalanceAction(
      undefined,
      fd({ balanceId: id, reason: "ganti" }),
    );

    const second = await createOpeningBalanceAction(
      undefined,
      createForm(BALANCED, { clientRequestId: "dddddddd-0000-4000-8000-0000000000a4" }),
    );
    expect(second.ok).toBe(true);
    const secondId = openingBalanceRows[1].id;
    const posted = await postOpeningBalanceAction(
      undefined,
      fd({ balanceId: secondId }),
    );
    expect(posted.ok).toBe(true);
    expect(journalEntryRows).toHaveLength(3); // OB + void + new OB
  });
});

describe("cutover-date protection", () => {
  function seedOperationalJournal(
    entryDate: string,
    sourceType = "SALE",
  ) {
    const entry = makeJournalEntry({
      id: `jrn-op-${entryDate}`,
      companyId: "co-a",
      sourceType,
      sourceId: `src-${entryDate}`,
      entryNumber: `JRN-${entryDate.replaceAll("-", "")}-0001`,
      entryDate: new Date(`${entryDate}T00:00:00Z`),
    });
    journalEntryRows.push(entry);
    journalEntryLineRows.push(
      makeJournalEntryLine({
        id: `jrl-op-${entryDate}`,
        companyId: "co-a",
        journalEntryId: entry.id,
        accountId: ACC.CASH,
        debit: new Prisma.Decimal(1000),
      }),
      makeJournalEntryLine({
        id: `jrl-op-cr-${entryDate}`,
        companyId: "co-a",
        journalEntryId: entry.id,
        accountId: ACC.REVENUE,
        credit: new Prisma.Decimal(1000),
      }),
    );
  }

  it("rejects posting when an operational journal exists on the effective date", async () => {
    seedOperationalJournal("2026-01-01");
    await createOpeningBalanceAction(undefined, createForm(BALANCED));
    const result = await postOpeningBalanceAction(
      undefined,
      fd({ balanceId: openingBalanceRows[0].id }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("CONFLICT");
    expect(openingBalanceRows[0].status).toBe("DRAFT");
    expect(journalEntryRows).toHaveLength(1); // only the seeded journal
  });

  it("rejects posting when an operational journal predates the effective date", async () => {
    seedOperationalJournal("2025-12-15");
    await createOpeningBalanceAction(undefined, createForm(BALANCED));
    const result = await postOpeningBalanceAction(
      undefined,
      fd({ balanceId: openingBalanceRows[0].id }),
    );
    expect(result.ok).toBe(false);
  });

  it("accepts posting when all operational journals are strictly after the effective date", async () => {
    seedOperationalJournal("2026-01-02");
    await createOpeningBalanceAction(undefined, createForm(BALANCED));
    const result = await postOpeningBalanceAction(
      undefined,
      fd({ balanceId: openingBalanceRows[0].id }),
    );
    expect(result.ok).toBe(true);
    expect(journalEntryRows).toHaveLength(2);
  });

  it("excludes opening-balance journals so a voided balance can be replaced", async () => {
    // First OB at 2026-01-01, posted then voided — its journals are dated
    // on/before the new effective date but must not block replacement.
    await createOpeningBalanceAction(undefined, createForm(BALANCED));
    const firstId = openingBalanceRows[0].id;
    await postOpeningBalanceAction(undefined, fd({ balanceId: firstId }));
    await voidOpeningBalanceAction(
      undefined,
      fd({ balanceId: firstId, reason: "ganti" }),
    );

    const second = await createOpeningBalanceAction(
      undefined,
      createForm(BALANCED, {
        effectiveDate: "2026-01-01",
        clientRequestId: "dddddddd-0000-4000-8000-0000000000a5",
      }),
    );
    expect(second.ok).toBe(true);
    const posted = await postOpeningBalanceAction(
      undefined,
      fd({ balanceId: openingBalanceRows[1].id }),
    );
    expect(posted.ok).toBe(true);
    expect(openingBalanceRows[1].status).toBe("POSTED");
  });
});

describe("cancelOpeningBalanceAction", () => {
  it("cancels a draft", async () => {
    await createOpeningBalanceAction(undefined, createForm(BALANCED));
    const result = await cancelOpeningBalanceAction(
      undefined,
      fd({ balanceId: openingBalanceRows[0].id }),
    );
    expect(result.ok).toBe(true);
    expect(openingBalanceRows[0].status).toBe("CANCELLED");
    expect(journalEntryRows).toHaveLength(0);
  });
});
