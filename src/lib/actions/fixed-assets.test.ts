import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  createFixedAssetAction,
  disposeFixedAssetAction,
  runDepreciationAction,
  updateFixedAssetAction,
} from "@/lib/actions/fixed-assets";
import { requireActionUser } from "@/lib/auth-guards";
import {
  accountRows,
  fixedAssetDepreciationRows,
  fixedAssetRows,
  journalEntryLineRows,
  journalEntryRows,
  makeAccount,
  makeAccountMapping,
  makeJournalSeed,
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

const IDS = {
  FA: "bbbbbbbb-0000-4000-8000-0000000000f1",
  ACC_DEP: "bbbbbbbb-0000-4000-8000-0000000000f2",
  DEP_EXP: "bbbbbbbb-0000-4000-8000-0000000000f3",
  DISP_GAIN: "bbbbbbbb-0000-4000-8000-0000000000f4",
  DISP_LOSS: "bbbbbbbb-0000-4000-8000-0000000000f5",
} as const;

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function assetForm(overrides: Record<string, string> = {}): FormData {
  return fd({
    code: "FA-001",
    name: "Mesin Produksi",
    acquisitionDate: "2026-01-15",
    cost: "120000",
    salvageValue: "0",
    usefulLifeMonths: "12",
    paymentMethod: "CASH",
    ...overrides,
  });
}

function seed() {
  const journal = makeJournalSeed("co-a");
  resetInventoryRows({
    accounts: [
      ...journal.accounts,
      makeAccount({ id: IDS.FA, companyId: "co-a", name: "Aset Tetap", type: "ASSET", code: "1-10" }),
      makeAccount({ id: IDS.ACC_DEP, companyId: "co-a", name: "Akum. Penyusutan", type: "ASSET", code: "1-11" }),
      makeAccount({ id: IDS.DEP_EXP, companyId: "co-a", name: "Beban Penyusutan", type: "EXPENSE", code: "5-10" }),
      makeAccount({ id: IDS.DISP_GAIN, companyId: "co-a", name: "Laba Pelepasan", type: "REVENUE", code: "4-10" }),
      makeAccount({ id: IDS.DISP_LOSS, companyId: "co-a", name: "Rugi Pelepasan", type: "EXPENSE", code: "5-11" }),
    ],
    accountMappings: [
      ...journal.accountMappings,
      makeAccountMapping({ companyId: "co-a", purpose: "FIXED_ASSET", accountId: IDS.FA }),
      makeAccountMapping({ companyId: "co-a", purpose: "ACCUMULATED_DEPRECIATION", accountId: IDS.ACC_DEP }),
      makeAccountMapping({ companyId: "co-a", purpose: "DEPRECIATION_EXPENSE", accountId: IDS.DEP_EXP }),
      makeAccountMapping({ companyId: "co-a", purpose: "DISPOSAL_GAIN", accountId: IDS.DISP_GAIN }),
      makeAccountMapping({ companyId: "co-a", purpose: "DISPOSAL_LOSS", accountId: IDS.DISP_LOSS }),
    ],
  });
}

function linesOf(entryId: string) {
  return journalEntryLineRows.filter((line) => line.journalEntryId === entryId);
}

beforeEach(() => {
  vi.clearAllMocks();
  requireActionUserMock.mockResolvedValue(USER as never);
  seed();
});

describe("createFixedAssetAction", () => {
  it("creates the asset and posts the acquisition journal (Dr Aset Tetap / Cr Kas)", async () => {
    const result = await createFixedAssetAction(undefined, assetForm());
    expect(result.ok).toBe(true);
    expect(fixedAssetRows).toHaveLength(1);
    const asset = fixedAssetRows[0];
    expect(asset.code).toBe("FA-001");
    expect(asset.monthlyDepreciation.toString()).toBe("10000");
    expect(asset.status).toBe("ACTIVE");

    expect(journalEntryRows).toHaveLength(1);
    const entry = journalEntryRows[0];
    expect(entry.sourceType).toBe("FIXED_ASSET");
    expect(entry.sourceId).toBe(asset.id);
    const lines = linesOf(entry.id);
    expect(lines).toHaveLength(2);
    const debit = lines.find((l) => l.accountId === IDS.FA);
    const credit = lines.find((l) => l.accountId !== IDS.FA);
    expect(debit?.debit.toString()).toBe("120000");
    expect(credit?.credit.toString()).toBe("120000");
    expect(accountRows.find((a) => a.id === credit?.accountId)?.code).toBe(
      "aaaaaaaa-0000-4000-8000-0000000000c1",
    );
  });

  it("credits ACCOUNTS_PAYABLE when onCredit is set", async () => {
    const result = await createFixedAssetAction(
      undefined,
      assetForm({ onCredit: "true" }),
    );
    expect(result.ok).toBe(true);
    const entry = journalEntryRows[0];
    const credit = linesOf(entry.id).find((l) => l.credit.gt(0));
    const payableId = accountRows.find((a) => a.name === "Utang Usaha")?.id;
    expect(credit?.accountId).toBe(payableId);
    expect(fixedAssetRows[0].onCredit).toBe(true);
  });

  it("rejects duplicate codes within the company", async () => {
    await createFixedAssetAction(undefined, assetForm());
    const second = await createFixedAssetAction(undefined, assetForm());
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.code).toBe("CONFLICT");
    expect(fixedAssetRows).toHaveLength(1);
    expect(journalEntryRows).toHaveLength(1);
  });

  it("rejects salvage value >= cost", async () => {
    const result = await createFixedAssetAction(
      undefined,
      assetForm({ salvageValue: "120000" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("VALIDATION");
    expect(fixedAssetRows).toHaveLength(0);
  });

  it("does not leak assets across companies", async () => {
    await createFixedAssetAction(undefined, assetForm());
    requireActionUserMock.mockResolvedValue({
      ...USER,
      companyId: "co-b",
    } as never);
    const result = await updateFixedAssetAction(
      undefined,
      fd({ assetId: fixedAssetRows[0].id, name: "Renamed" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("NOT_FOUND");
    expect(fixedAssetRows[0].name).toBe("Mesin Produksi");
  });
});

describe("runDepreciationAction", () => {
  async function createAsset(overrides: Record<string, string> = {}) {
    const result = await createFixedAssetAction(undefined, assetForm(overrides));
    expect(result.ok).toBe(true);
    return fixedAssetRows[0];
  }

  it("posts monthly depreciation with correct journal lines", async () => {
    const asset = await createAsset();
    journalEntryRows.length = 0;
    journalEntryLineRows.length = 0;

    const result = await runDepreciationAction(
      undefined,
      fd({ periodMonth: "2026-02" }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.message).toContain("1 aset diposting");

    expect(fixedAssetDepreciationRows).toHaveLength(1);
    const dep = fixedAssetDepreciationRows[0];
    expect(dep.periodMonth).toBe("2026-02");
    expect(dep.amount.toString()).toBe("10000");

    const entry = journalEntryRows.find((e) => e.sourceType === "FIXED_ASSET_DEPRECIATION");
    expect(entry).toBeDefined();
    const lines = linesOf(entry!.id);
    expect(lines.find((l) => l.accountId === IDS.DEP_EXP)?.debit.toString()).toBe("10000");
    expect(lines.find((l) => l.accountId === IDS.ACC_DEP)?.credit.toString()).toBe("10000");

    const updated = fixedAssetRows.find((a) => a.id === asset.id)!;
    expect(updated.accumulatedDepreciation.toString()).toBe("10000");
    expect(updated.status).toBe("ACTIVE");
  });

  it("is idempotent — re-running the same period posts nothing", async () => {
    await createAsset();
    await runDepreciationAction(undefined, fd({ periodMonth: "2026-02" }));
    const second = await runDepreciationAction(undefined, fd({ periodMonth: "2026-02" }));
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.message).toContain("0 aset diposting");
    expect(fixedAssetDepreciationRows).toHaveLength(1);
    expect(
      journalEntryRows.filter((e) => e.sourceType === "FIXED_ASSET_DEPRECIATION"),
    ).toHaveLength(1);
  });

  it("skips the acquisition month and depreciates exactly usefulLifeMonths periods", async () => {
    await createAsset({ usefulLifeMonths: "2", cost: "20000" });
    // Acquisition month 2026-01 is not eligible.
    await runDepreciationAction(undefined, fd({ periodMonth: "2026-01" }));
    expect(fixedAssetDepreciationRows).toHaveLength(0);

    await runDepreciationAction(undefined, fd({ periodMonth: "2026-02" }));
    await runDepreciationAction(undefined, fd({ periodMonth: "2026-03" }));
    const asset = fixedAssetRows[0];
    expect(asset.accumulatedDepreciation.toString()).toBe("20000");
    expect(asset.status).toBe("FULLY_DEPRECIATED");

    // Beyond useful life: nothing more posts.
    await runDepreciationAction(undefined, fd({ periodMonth: "2026-04" }));
    expect(fixedAssetDepreciationRows).toHaveLength(2);
  });

  it("absorbs rounding drift in the final period", async () => {
    // 100000 / 3 = 33333.33/month; base must be fully absorbed.
    await createAsset({ cost: "100000", usefulLifeMonths: "3" });
    for (const period of ["2026-02", "2026-03", "2026-04"]) {
      await runDepreciationAction(undefined, fd({ periodMonth: period }));
    }
    const asset = fixedAssetRows[0];
    expect(asset.accumulatedDepreciation.toString()).toBe("100000");
    expect(asset.status).toBe("FULLY_DEPRECIATED");
    const amounts = fixedAssetDepreciationRows.map((d) => d.amount.toNumber());
    expect(amounts.reduce((a, b) => a + b, 0)).toBeCloseTo(100000, 2);
    expect(amounts[2]).toBeCloseTo(33333.34, 2);
  });
});

describe("disposeFixedAssetAction", () => {
  async function createAsset(overrides: Record<string, string> = {}) {
    const result = await createFixedAssetAction(undefined, assetForm(overrides));
    expect(result.ok).toBe(true);
    return fixedAssetRows[0];
  }

  it("writes off cost and accumulated depreciation and posts the gain", async () => {
    const asset = await createAsset();
    await runDepreciationAction(undefined, fd({ periodMonth: "2026-02" }));
    journalEntryRows.length = 0;
    journalEntryLineRows.length = 0;

    // NBV = 120000 - 10000 = 110000; proceeds 115000 -> gain 5000.
    const result = await disposeFixedAssetAction(
      undefined,
      fd({
        assetId: asset.id,
        disposalDate: "2026-03-10",
        disposalProceeds: "115000",
        paymentMethod: "CASH",
      }),
    );
    expect(result.ok).toBe(true);

    const entry = journalEntryRows.find((e) => e.sourceType === "FIXED_ASSET_DISPOSAL");
    expect(entry).toBeDefined();
    const lines = linesOf(entry!.id);
    // Dr Kas 115000 + Dr Akum. Penyusutan 10000 = 125000
    // Cr Aset Tetap 120000 + Cr Laba Pelepasan 5000 = 125000
    const sumDebit = lines.reduce((acc, l) => acc.add(l.debit), new Prisma.Decimal(0));
    const sumCredit = lines.reduce((acc, l) => acc.add(l.credit), new Prisma.Decimal(0));
    expect(sumDebit.toString()).toBe("125000");
    expect(sumCredit.toString()).toBe("125000");
    expect(lines.find((l) => l.accountId === IDS.DISP_GAIN)?.credit.toString()).toBe("5000");
    expect(lines.find((l) => l.accountId === IDS.ACC_DEP)?.debit.toString()).toBe("10000");

    const updated = fixedAssetRows.find((a) => a.id === asset.id)!;
    expect(updated.status).toBe("DISPOSED");
    expect(updated.disposalProceeds?.toString()).toBe("115000");
  });

  it("posts a loss when proceeds are below net book value", async () => {
    const asset = await createAsset();
    // NBV = 120000; proceeds 100000 -> loss 20000.
    const result = await disposeFixedAssetAction(
      undefined,
      fd({
        assetId: asset.id,
        disposalDate: "2026-03-10",
        disposalProceeds: "100000",
        paymentMethod: "CASH",
      }),
    );
    expect(result.ok).toBe(true);
    const entry = journalEntryRows.find((e) => e.sourceType === "FIXED_ASSET_DISPOSAL")!;
    const lines = linesOf(entry.id);
    expect(lines.find((l) => l.accountId === IDS.DISP_LOSS)?.debit.toString()).toBe("20000");
  });

  it("blocks disposing an already-disposed asset", async () => {
    const asset = await createAsset();
    const form = fd({
      assetId: asset.id,
      disposalDate: "2026-03-10",
      disposalProceeds: "0",
      paymentMethod: "CASH",
    });
    await disposeFixedAssetAction(undefined, form);
    const second = await disposeFixedAssetAction(undefined, form);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.code).toBe("BUSINESS");
    expect(
      journalEntryRows.filter((e) => e.sourceType === "FIXED_ASSET_DISPOSAL"),
    ).toHaveLength(1);
  });

  it("blocks depreciation updates on disposed assets", async () => {
    const asset = await createAsset();
    await disposeFixedAssetAction(
      undefined,
      fd({
        assetId: asset.id,
        disposalDate: "2026-03-10",
        disposalProceeds: "120000",
        paymentMethod: "CASH",
      }),
    );
    const result = await runDepreciationAction(
      undefined,
      fd({ periodMonth: "2026-02" }),
    );
    expect(result.ok).toBe(true);
    expect(fixedAssetDepreciationRows).toHaveLength(0);
  });
});
