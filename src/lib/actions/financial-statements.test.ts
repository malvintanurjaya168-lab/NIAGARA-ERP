import { describe, expect, it, vi, beforeEach } from "vitest";
import { ActionError } from "@/lib/errors";
import {
  saveFinancialMappingsAction,
  saveFinancialNoteAction,
} from "@/lib/actions/financial-statements";
import { requireActionUser } from "@/lib/auth-guards";
import {
  accountRows,
  makeAccount,
  resetInventoryRows,
  statementMappingRows,
  statementNoteRows,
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

const OWNER_A = {
  id: "user-1",
  companyId: "co-a",
  fullName: "Owner A",
  email: "owner@a.test",
  role: "OWNER",
  isActive: true,
};

const ACC = {
  CASH: "aaaaaaaa-0000-4000-8000-0000000000e1",
  REVENUE: "aaaaaaaa-0000-4000-8000-0000000000e2",
  PAYABLE: "aaaaaaaa-0000-4000-8000-0000000000e3",
  FOREIGN: "bbbbbbbb-0000-4000-8000-0000000000e4",
} as const;

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function mappingsFd(mappings: { accountId: string; statementLine: string }[]) {
  return fd({ mappings: JSON.stringify(mappings) });
}

beforeEach(() => {
  resetInventoryRows();
  accountRows.push(
    makeAccount({ id: ACC.CASH, companyId: "co-a", code: "1-1000", name: "Kas", type: "ASSET" }),
    makeAccount({ id: ACC.REVENUE, companyId: "co-a", code: "4-1000", name: "Pendapatan", type: "REVENUE" }),
    makeAccount({ id: ACC.PAYABLE, companyId: "co-a", code: "2-1000", name: "Utang", type: "LIABILITY" }),
    makeAccount({ id: ACC.FOREIGN, companyId: "co-b", code: "1-1000", name: "Kas B", type: "ASSET" }),
  );
  requireActionUserMock.mockReset();
  requireActionUserMock.mockResolvedValue(OWNER_A as never);
});

describe("saveFinancialMappingsAction", () => {
  it("requires financialMapping.manage permission", async () => {
    await saveFinancialMappingsAction(undefined, mappingsFd([]));
    expect(requireActionUserMock).toHaveBeenCalledWith("financialMapping.manage");
  });

  it("rejects forbidden users before touching data", async () => {
    requireActionUserMock.mockRejectedValue(
      new ActionError("tidak ada izin", "FORBIDDEN"),
    );
    const result = await saveFinancialMappingsAction(
      undefined,
      mappingsFd([{ accountId: ACC.CASH, statementLine: "BS_CASH" }]),
    );
    expect(result).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(statementMappingRows).toHaveLength(0);
  });

  it("rejects an incompatible AccountType", async () => {
    const result = await saveFinancialMappingsAction(
      undefined,
      mappingsFd([{ accountId: ACC.REVENUE, statementLine: "BS_CASH" }]),
    );
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toContain("tidak dapat dipetakan");
    expect(statementMappingRows).toHaveLength(0);
  });

  it("rejects unknown statement lines", async () => {
    const result = await saveFinancialMappingsAction(
      undefined,
      mappingsFd([{ accountId: ACC.CASH, statementLine: "BS_FAKES" }]),
    );
    expect(result.ok).toBe(false);
  });

  it("rejects accounts belonging to another company", async () => {
    const result = await saveFinancialMappingsAction(
      undefined,
      mappingsFd([{ accountId: ACC.FOREIGN, statementLine: "BS_CASH" }]),
    );
    expect(result).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  it("saves a valid mapping set scoped to the session company", async () => {
    statementMappingRows.push({
      id: "old-1",
      companyId: "co-a",
      accountId: ACC.PAYABLE,
      statementLine: "BS_TRADE_PAYABLE",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await saveFinancialMappingsAction(
      undefined,
      mappingsFd([
        { accountId: ACC.CASH, statementLine: "BS_CASH" },
        { accountId: ACC.REVENUE, statementLine: "IS_REVENUE_OPERATING" },
      ]),
    );

    expect(result.ok).toBe(true);
    // Old mapping replaced atomically; only the two new rows remain.
    expect(statementMappingRows).toHaveLength(2);
    expect(statementMappingRows.every((r) => r.companyId === "co-a")).toBe(true);
    expect(statementMappingRows.map((r) => r.accountId).sort()).toEqual(
      [ACC.CASH, ACC.REVENUE].sort(),
    );
  });
});

describe("saveFinancialNoteAction", () => {
  it("requires financialNotes.manage permission", async () => {
    await saveFinancialNoteAction(
      undefined,
      fd({ sectionKey: "cash", title: "4. Kas", content: "Isi" }),
    );
    expect(requireActionUserMock).toHaveBeenCalledWith("financialNotes.manage");
  });

  it("rejects unknown CALK sections", async () => {
    const result = await saveFinancialNoteAction(
      undefined,
      fd({ sectionKey: "hacked", title: "X", content: "Y" }),
    );
    expect(result.ok).toBe(false);
    expect(statementNoteRows).toHaveLength(0);
  });

  it("creates then updates a note for the session company", async () => {
    const first = await saveFinancialNoteAction(
      undefined,
      fd({ sectionKey: "cash", title: "4. Kas dan Setara Kas", content: "Versi 1" }),
    );
    expect(first.ok).toBe(true);
    expect(statementNoteRows).toHaveLength(1);
    expect(statementNoteRows[0].companyId).toBe("co-a");

    const second = await saveFinancialNoteAction(
      undefined,
      fd({ sectionKey: "cash", title: "4. Kas dan Setara Kas", content: "Versi 2" }),
    );
    expect(second.ok).toBe(true);
    expect(statementNoteRows).toHaveLength(1);
    expect(statementNoteRows[0].content).toBe("Versi 2");
    expect(statementNoteRows[0].updatedById).toBe(OWNER_A.id);
  });

  it("does not leak notes across companies", async () => {
    statementNoteRows.push({
      id: "note-b",
      companyId: "co-b",
      sectionKey: "cash",
      title: "4. Kas",
      content: "Rahasia B",
      updatedById: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await saveFinancialNoteAction(
      undefined,
      fd({ sectionKey: "cash", title: "4. Kas", content: "Data A" }),
    );
    expect(result.ok).toBe(true);
    // co-b row untouched; a new co-a row created.
    expect(statementNoteRows).toHaveLength(2);
    expect(statementNoteRows.find((r) => r.id === "note-b")!.content).toBe("Rahasia B");
  });
});
