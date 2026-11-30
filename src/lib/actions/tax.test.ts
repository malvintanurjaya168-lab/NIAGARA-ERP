import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  postPphFinalAssessmentAction,
  postPpnAssessmentAction,
  postPayrollRunAction,
  postTaxSettlementAction,
  saveTaxAccountMappingAction,
  voidPayrollRunAction,
  voidTaxAssessmentAction,
} from "@/lib/actions/tax";
import { getTaxDashboard, getTaxSettingsData } from "@/lib/queries/tax";
import { requireActionUser } from "@/lib/auth-guards";
import {
  accountRows,
  auditLogRows,
  companyTaxProfileRows,
  employeeTaxProfileRows,
  fakeInventoryPrisma,
  journalEntryLineRows,
  journalEntryRows,
  makeAccount,
  makeJournalEntry,
  makeJournalEntryLine,
  payrollLineRows,
  payrollRunRows,
  purchaseReceiptRows,
  resetInventoryRows,
  saleRows,
  taxAccountMappingRows,
  taxAssessmentRows,
  taxRuleRowsFake,
  taxSettlementRows,
  type FakePurchaseReceiptRow,
  type FakeSaleRow,
} from "@/test-utils/fake-inventory";
import type { TaxRow } from "@/test-utils/fake-inventory";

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

const CO = "co-a";
const USER = {
  id: "user-1",
  companyId: CO,
  fullName: "Finance",
  email: "fin@a.test",
  role: "FINANCE",
  isActive: true,
};

const D = (v: string | number) => new Prisma.Decimal(v);

const ACC = {
  OUT_VAT: "11111111-0000-4000-8000-0000000000a1",
  IN_VAT: "11111111-0000-4000-8000-0000000000a2",
  PF_EXP: "11111111-0000-4000-8000-0000000000a3",
  PF_PAY: "11111111-0000-4000-8000-0000000000a4",
  P21_EXP: "11111111-0000-4000-8000-0000000000a5",
  P21_PAY: "11111111-0000-4000-8000-0000000000a6",
  P21_NET: "11111111-0000-4000-8000-0000000000a7",
  CASH: "11111111-0000-4000-8000-0000000000a8",
};

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function pushTaxRow(rows: TaxRow[], row: Record<string, unknown>) {
  rows.push({ id: `t-${rows.length + 1}-${Math.random().toString(36).slice(2, 8)}`, createdAt: new Date(), updatedAt: new Date(), ...row } as TaxRow);
}

function seedTaxAccounts() {
  accountRows.push(
    makeAccount({ id: ACC.OUT_VAT, companyId: CO, name: "PPN Keluaran", type: "LIABILITY" }),
    makeAccount({ id: ACC.IN_VAT, companyId: CO, name: "PPN Masukan", type: "ASSET" }),
    makeAccount({ id: ACC.PF_EXP, companyId: CO, name: "Beban PPh Final", type: "EXPENSE" }),
    makeAccount({ id: ACC.PF_PAY, companyId: CO, name: "Utang PPh Final", type: "LIABILITY" }),
    makeAccount({ id: ACC.P21_EXP, companyId: CO, name: "Beban Gaji", type: "EXPENSE" }),
    makeAccount({ id: ACC.P21_PAY, companyId: CO, name: "Utang PPh 21", type: "LIABILITY" }),
    makeAccount({ id: ACC.P21_NET, companyId: CO, name: "Utang Gaji Bersih", type: "LIABILITY" }),
    makeAccount({ id: ACC.CASH, companyId: CO, name: "Kas", type: "ASSET" }),
  );
  for (const [purpose, accountId] of [
    ["OUTPUT_VAT", ACC.OUT_VAT],
    ["INPUT_VAT", ACC.IN_VAT],
    ["PPH_FINAL_EXPENSE", ACC.PF_EXP],
    ["PPH_FINAL_PAYABLE", ACC.PF_PAY],
    ["PPH21_EXPENSE", ACC.P21_EXP],
    ["PPH21_PAYABLE", ACC.P21_PAY],
    ["PPH21_NET_PAYABLE", ACC.P21_NET],
  ] as const) {
    taxAccountMappingRows.push({
      id: `map-${purpose}`, companyId: CO, purpose, accountId,
      createdAt: new Date(), updatedAt: new Date(),
    });
  }
}

function seedPpnRule() {
  taxRuleRowsFake.push({
    id: "rule-ppn", ruleKey: "PPN_OUTPUT", version: "PMK-131-2024",
    taxType: "PPN", objectKey: "STANDARD", rate: D("0.12"),
    dppMethod: "DPP_NILAI_LAIN", dppFactor: D("0.9166666666666667"),
    formula: null, effectiveFrom: new Date("2025-01-01"), effectiveTo: null,
    legalBasis: "test", articleRef: null, sourceUrl: null, isActive: true,
    createdAt: new Date(),
  } as TaxRow);
}

function makeSale(overrides: Partial<FakeSaleRow>): FakeSaleRow {
  return {
    id: `sale-${Math.random().toString(36).slice(2, 8)}`,
    companyId: CO,
    transactionNumber: "TRX-1",
    cashierId: "user-1",
    paymentMethod: "CASH",
    status: "COMPLETED",
    totalAmount: D(0),
    outputVatTotal: D(0),
    clientRequestId: null,
    warehouseId: null,
    voidedAt: null,
    voidedById: null,
    voidReason: null,
    items: [],
    createdAt: new Date("2026-06-01T00:00:00Z"),
    ...overrides,
  };
}

function makeReceipt(overrides: Partial<FakePurchaseReceiptRow>): FakePurchaseReceiptRow {
  return {
    id: `rcpt-${Math.random().toString(36).slice(2, 8)}`,
    companyId: CO,
    purchaseId: "pur-1",
    receiptNumber: "RCV-1",
    receivedAt: new Date("2026-06-20T00:00:00Z"),
    receivedById: "user-1",
    note: null,
    clientRequestId: null,
    inputVatAmount: D(0),
    vatRecoverable: false,
    taxInvoiceNumber: null,
    taxInvoiceDate: null,
    createdAt: new Date("2026-06-20T00:00:00Z"),
    ...overrides,
  };
}

function seedPpnPeriodData() {
  seedTaxAccounts();
  seedPpnRule();
  saleRows.push(
    // June sale: +11.000 output VAT.
    makeSale({ soldAt: new Date("2026-06-10T00:00:00Z"), outputVatTotal: D(11000), totalAmount: D(111000) }),
    // Sold in May, voided in June: −5.000 reversal in June period.
    makeSale({
      status: "VOIDED",
      soldAt: new Date("2026-05-20T00:00:00Z"),
      voidedAt: new Date("2026-06-15T00:00:00Z"),
      outputVatTotal: D(5000), totalAmount: D(55000),
    }),
    // Sold AND voided inside June: nets to zero.
    makeSale({
      status: "VOIDED",
      soldAt: new Date("2026-06-05T00:00:00Z"),
      voidedAt: new Date("2026-06-06T00:00:00Z"),
      outputVatTotal: D(7000), totalAmount: D(77000),
    }),
  );
  purchaseReceiptRows.push(
    // Tax-invoice date inside June → counts.
    makeReceipt({
      inputVatAmount: D(3000), vatRecoverable: true,
      taxInvoiceDate: new Date("2026-06-05T00:00:00Z"),
    }),
    // No tax-invoice date → receivedAt inside June counts.
    makeReceipt({
      receivedAt: new Date("2026-06-20T00:00:00Z"),
      inputVatAmount: D(2000), vatRecoverable: true,
    }),
    // Non-recoverable → excluded.
    makeReceipt({ inputVatAmount: D(9999), vatRecoverable: false, receivedAt: new Date("2026-06-21T00:00:00Z") }),
    // Tax point in July even though received in June → excluded from June.
    makeReceipt({
      receivedAt: new Date("2026-06-25T00:00:00Z"),
      inputVatAmount: D(4000), vatRecoverable: true,
      taxInvoiceDate: new Date("2026-07-01T00:00:00Z"),
    }),
  );
}

beforeEach(() => {
  resetInventoryRows({ costingMethod: "LAST_COST" });
  requireActionUserMock.mockResolvedValue(USER as never);
});

describe("PPh Final assessment", () => {
  function seedPphFinalProfile() {
    companyTaxProfileRows.push({
      id: "ctp-1", companyId: CO, legalForm: "OP", npwp: null,
      pkpStatus: false, pkpEffectiveDate: null, fiscalYearNote: null,
      pphFinalRegime: "FINAL_UMKM", pphFinalEntityType: "WP_OP",
      pphFinalRegistrationDate: new Date("2024-01-01"),
      pphFinalExternalTurnoverConfirmed: false,
      pphFinalExternalTurnoverYtd: null, pphFinalSpouseTurnoverYtd: null,
      pphFinalNotes: null, isActive: true,
      createdAt: new Date(), updatedAt: new Date(),
    } as TaxRow);
    taxRuleRowsFake.push({
      id: "rule-pf", ruleKey: "PPH_FINAL_UMKM", version: "PP-55-2022-PP-20-2026",
      taxType: "PPH_FINAL", objectKey: "MONTHLY_TURNOVER", rate: D("0.005"),
      dppMethod: null, dppFactor: null,
      formula: { annualThreshold: 4800000000, individualExemptionAnnual: 500000000, coopMaxYears: 4 },
      effectiveFrom: new Date("2022-01-01"), effectiveTo: null,
      legalBasis: "test", articleRef: null, sourceUrl: null, isActive: true,
      createdAt: new Date(),
    } as TaxRow);
    seedTaxAccounts();
  }

  it("blocks posting until OWNER confirms eligibility review", async () => {
    seedPphFinalProfile();
    saleRows.push(makeSale({ soldAt: new Date("2026-06-10T00:00:00Z"), totalAmount: D(100_000_000), outputVatTotal: D(0) }));

    const res = await postPphFinalAssessmentAction(undefined, fd({ period: "2026-06" }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("konfirmasi OWNER");
    expect(taxAssessmentRows).toHaveLength(0);
  });

  it("posts with confirmation + note and stores the decision", async () => {
    seedPphFinalProfile();
    // 600jt YTD exceeds the WP_OP Rp500jt exemption → 0.5% applies.
    saleRows.push(makeSale({ soldAt: new Date("2026-06-10T00:00:00Z"), totalAmount: D(600_000_000), outputVatTotal: D(0) }));

    const res = await postPphFinalAssessmentAction(undefined, fd({
      period: "2026-06",
      eligibilityConfirmed: "true",
      eligibilityNote: "OM sudah dicek, tidak ada pengecualian",
    }));
    expect(res.ok).toBe(true);
    const a = taxAssessmentRows[0];
    const details = a.details as Record<string, unknown>;
    expect(details.eligibilityConfirmed).toBe(true);
    expect(details.eligibilityNote).toContain("OM");
    expect(Number(a.taxAmount)).toBe(3000000);
  });
});

describe("voidTaxAssessmentAction", () => {
  const ASSESSMENT_ID = "22222222-0000-4000-8000-000000000001";
  const JOURNAL_ID = "jrn-assess-1";

  function seedAssessment(overrides: Record<string, unknown> = {}) {
    taxAssessmentRows.push({
      id: ASSESSMENT_ID, companyId: CO, taxType: "PPH_FINAL", period: "2026-05",
      status: "POSTED", taxableBase: D(100_000_000), taxAmount: D(500000),
      details: null, ruleVersion: "V1", journalEntryId: JOURNAL_ID,
      assessedById: "user-1", assessedAt: new Date(), voidedAt: null,
      voidedById: null, voidReason: null, createdAt: new Date(), updatedAt: new Date(),
      ...overrides,
    } as TaxRow);
    journalEntryRows.push(
      makeJournalEntry({
        id: JOURNAL_ID, companyId: CO, sourceType: "TAX_ASSESSMENT", sourceId: ASSESSMENT_ID,
      }),
    );
    journalEntryLineRows.push(
      makeJournalEntryLine({ id: "l1", companyId: CO, journalEntryId: JOURNAL_ID, accountId: ACC.PF_EXP, debit: D(500000), credit: D(0) }),
      makeJournalEntryLine({ id: "l2", companyId: CO, journalEntryId: JOURNAL_ID, accountId: ACC.PF_PAY, debit: D(0), credit: D(500000) }),
    );
  }

  it("reverses the exact assessment journal and voids atomically", async () => {
    seedAssessment();
    const res = await voidTaxAssessmentAction(undefined, fd({ assessmentId: ASSESSMENT_ID, reason: "salah periode" }));
    expect(res.ok).toBe(true);

    expect(taxAssessmentRows[0].status).toBe("VOIDED");
    const reversal = journalEntryRows.find((j) => j.sourceType === "TAX_ASSESSMENT_VOID");
    expect(reversal).toBeTruthy();
    expect(reversal!.reversesEntryId).toBe(JOURNAL_ID);
    expect(reversal!.sourceId).toBe(ASSESSMENT_ID);
    const revLines = journalEntryLineRows.filter((l) => l.journalEntryId === reversal!.id);
    expect(revLines).toHaveLength(2);
    // debit/credit swapped vs original
    expect(revLines.find((l) => l.accountId === ACC.PF_EXP)!.debit.toString()).toBe("0");
    expect(revLines.find((l) => l.accountId === ACC.PF_EXP)!.credit.toString()).toBe("500000");
    expect(revLines.find((l) => l.accountId === ACC.PF_PAY)!.debit.toString()).toBe("500000");
    // original journal untouched
    const origLines = journalEntryLineRows.filter((l) => l.journalEntryId === JOURNAL_ID);
    expect(origLines.find((l) => l.accountId === ACC.PF_EXP)!.debit.toString()).toBe("500000");
    expect(auditLogRows.some((a) => a.action === "VOID")).toBe(true);
  });

  it("rejects a duplicate void", async () => {
    seedAssessment();
    await voidTaxAssessmentAction(undefined, fd({ assessmentId: ASSESSMENT_ID, reason: "salah periode" }));
    const res = await voidTaxAssessmentAction(undefined, fd({ assessmentId: ASSESSMENT_ID, reason: "lagi" }));
    expect(res.ok).toBe(false);
  });

  it("blocks void when a settlement exists for the period", async () => {
    seedAssessment();
    taxSettlementRows.push({
      id: "set-1", companyId: CO, taxType: "PPH_FINAL", period: "2026-05",
      amount: D(500000), paidAt: new Date(), billingCode: null, evidenceRef: null,
      cashAccountId: ACC.CASH, journalEntryId: null, clientRequestId: "req-legacy",
      createdById: "user-1", createdAt: new Date(),
    } as TaxRow);
    const res = await voidTaxAssessmentAction(undefined, fd({ assessmentId: ASSESSMENT_ID, reason: "salah periode" }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("CONFLICT");
    expect(taxAssessmentRows[0].status).toBe("POSTED");
    expect(journalEntryRows.filter((j) => j.sourceType === "TAX_ASSESSMENT_VOID")).toHaveLength(0);
  });

  it("rejects void of a nonzero assessment with no journal (integrity)", async () => {
    seedAssessment({ journalEntryId: null });
    const res = await voidTaxAssessmentAction(undefined, fd({ assessmentId: ASSESSMENT_ID, reason: "cek" }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("Integritas");
    expect(taxAssessmentRows[0].status).toBe("POSTED");
  });
});

describe("postPpnAssessmentAction", () => {
  it("computes net payable with void reversals and posts the offset journal", async () => {
    seedPpnPeriodData();
    const res = await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    expect(res.ok).toBe(true);

    const a = taxAssessmentRows[0];
    const d = a.details as Record<string, unknown>;
    // output = 11000 (June) − 5000 (May sale voided in June) + 0 (same-period void nets out)
    expect(Number(d.outputVat)).toBe(6000);
    // input = 3000 (tax invoice June) + 2000 (receivedAt June, no tax date)
    expect(Number(d.recoverableInputVat)).toBe(5000);
    expect(Number(d.applied)).toBe(5000);
    expect(Number(d.netPayable)).toBe(1000);
    expect(Number(d.closingCarryForward)).toBe(0);
    expect(Number(a.taxAmount)).toBe(1000);

    const j = journalEntryRows.find((x) => x.sourceType === "TAX_ASSESSMENT");
    expect(j).toBeTruthy();
    const lines = journalEntryLineRows.filter((l) => l.journalEntryId === j!.id);
    expect(lines.find((l) => l.accountId === ACC.OUT_VAT)!.debit.toString()).toBe("5000");
    expect(lines.find((l) => l.accountId === ACC.IN_VAT)!.credit.toString()).toBe("5000");
    expect(a.journalEntryId).toBe(j!.id);
  });

  it("chains input-VAT carry-forward from the prior POSTED assessment", async () => {
    seedPpnPeriodData();
    pushTaxRow(taxAssessmentRows, {
      companyId: CO, taxType: "PPN", period: "2026-05", status: "POSTED",
      taxableBase: D(0), taxAmount: D(0),
      details: { closingCarryForward: 4000 }, ruleVersion: "V1",
      journalEntryId: null, assessedById: "user-1", assessedAt: new Date(),
    });
    const res = await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    expect(res.ok).toBe(true);
    const d = taxAssessmentRows.find((a) => a.period === "2026-06")!.details as Record<string, unknown>;
    // available = 5000 input + 4000 CF = 9000 > output 6000 → all output offset
    expect(Number(d.openingCarryForward)).toBe(4000);
    expect(Number(d.applied)).toBe(6000);
    expect(Number(d.netPayable)).toBe(0);
    expect(Number(d.closingCarryForward)).toBe(3000);
  });

  it("rejects a duplicate monthly assessment", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    const res = await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("CONFLICT");
  });

  it("rolls back assessment + journal when a required mapping is missing", async () => {
    seedPpnPeriodData();
    // Remove INPUT_VAT mapping → requireTaxAccount fails mid-transaction.
    const idx = taxAccountMappingRows.findIndex((m) => m.purpose === "INPUT_VAT");
    taxAccountMappingRows.splice(idx, 1);
    const res = await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    expect(res.ok).toBe(false);
    expect(taxAssessmentRows).toHaveLength(0);
    expect(journalEntryRows).toHaveLength(0);
  });
});

describe("PPN settlement", () => {
  it("settles the assessed net payable and blocks over-settlement", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));

    const ok = await postTaxSettlementAction(undefined, fd({
      taxType: "PPN", period: "2026-06", amount: "1000",
      paidAt: "2026-06-30", cashAccountId: ACC.CASH, billingCode: "", evidenceRef: "",
      clientRequestId: "66666666-0000-4000-8000-0000000000b1",
    }));
    expect(ok.ok).toBe(true);
    expect(taxSettlementRows).toHaveLength(1);
    expect(taxSettlementRows[0].clientRequestId).toBe("66666666-0000-4000-8000-0000000000b1");
    const j = journalEntryRows.find((x) => x.sourceType === "TAX_SETTLEMENT");
    expect(j).toBeTruthy();
    const lines = journalEntryLineRows.filter((l) => l.journalEntryId === j!.id);
    expect(lines.find((l) => l.accountId === ACC.OUT_VAT)!.debit.toString()).toBe("1000");
    expect(lines.find((l) => l.accountId === ACC.CASH)!.credit.toString()).toBe("1000");

    const over = await postTaxSettlementAction(undefined, fd({
      taxType: "PPN", period: "2026-06", amount: "1",
      paidAt: "2026-06-30", cashAccountId: ACC.CASH, billingCode: "", evidenceRef: "",
      clientRequestId: "66666666-0000-4000-8000-0000000000b2",
    }));
    expect(over.ok).toBe(false);
  });

  it("cannot void a PPN assessment after settlement", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    const a = taxAssessmentRows[0];
    a.id = "33333333-0000-4000-8000-000000000001";
    await postTaxSettlementAction(undefined, fd({
      taxType: "PPN", period: "2026-06", amount: "1000",
      paidAt: "2026-06-30", cashAccountId: ACC.CASH, billingCode: "", evidenceRef: "",
      clientRequestId: "66666666-0000-4000-8000-0000000000b3",
    }));
    const res = await voidTaxAssessmentAction(undefined, fd({ assessmentId: a.id, reason: "koreksi" }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("CONFLICT");
  });
});

describe("settlement idempotency & concurrency", () => {
  const settleFd = (over: Record<string, string> = {}) =>
    fd({
      taxType: "PPN", period: "2026-06", amount: "1000",
      paidAt: "2026-06-30", cashAccountId: ACC.CASH, billingCode: "", evidenceRef: "",
      clientRequestId: "77777777-0000-4000-8000-0000000000c1",
      ...over,
    });

  it("same clientRequestId returns the existing settlement without a second journal", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    const journalsBefore = journalEntryRows.length;

    const first = await postTaxSettlementAction(undefined, settleFd());
    expect(first.ok).toBe(true);
    const second = await postTaxSettlementAction(undefined, settleFd());
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.message).toContain("sudah tercatat");

    expect(taxSettlementRows).toHaveLength(1);
    expect(journalEntryRows.filter((j) => j.sourceType === "TAX_SETTLEMENT")).toHaveLength(1);
    // Only the settlement journal was added — the replay posted nothing.
    expect(journalEntryRows.length).toBe(journalsBefore + 1);
  });

  it("different requests cannot jointly over-settle the same liability", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" })); // net payable 1000

    const p1 = await postTaxSettlementAction(undefined, settleFd({
      amount: "600", clientRequestId: "77777777-0000-4000-8000-0000000000c2",
    }));
    expect(p1.ok).toBe(true);

    // Second distinct request recalculates outstanding (400 left) and fails.
    const p2 = await postTaxSettlementAction(undefined, settleFd({
      amount: "500", clientRequestId: "77777777-0000-4000-8000-0000000000c3",
    }));
    expect(p2.ok).toBe(false);

    // Exactly the remaining 400 succeeds — combined never exceeds 1000.
    const p3 = await postTaxSettlementAction(undefined, settleFd({
      amount: "400", clientRequestId: "77777777-0000-4000-8000-0000000000c4",
    }));
    expect(p3.ok).toBe(true);
    expect(taxSettlementRows).toHaveLength(2);
    const total = taxSettlementRows.reduce((s, r) => s.add(r.amount as Prisma.Decimal), D(0));
    expect(total.toString()).toBe("1000");
  });

  it("settlements for other periods/companies do not consume this liability", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    // A settlement against a different period is independent (no assessment
    // for 2026-07 → outstanding 0 → rejected, proving period isolation).
    const other = await postTaxSettlementAction(undefined, settleFd({
      period: "2026-07", clientRequestId: "77777777-0000-4000-8000-0000000000c5",
    }));
    expect(other.ok).toBe(false);
    expect(taxSettlementRows).toHaveLength(0);
  });

  it("rolls back settlement, journal and audit when a mapping is missing", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    const idx = taxAccountMappingRows.findIndex((m) => m.purpose === "OUTPUT_VAT");
    taxAccountMappingRows.splice(idx, 1);
    const auditsBefore = auditLogRows.length;

    const res = await postTaxSettlementAction(undefined, settleFd({
      clientRequestId: "77777777-0000-4000-8000-0000000000c6",
    }));
    expect(res.ok).toBe(false);
    expect(taxSettlementRows).toHaveLength(0);
    expect(journalEntryRows.filter((j) => j.sourceType === "TAX_SETTLEMENT")).toHaveLength(0);
    expect(auditLogRows).toHaveLength(auditsBefore);
  });

  it("rolls back settlement when journal posting fails", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    const auditsBefore = auditLogRows.length;

    const journalDelegate = fakeInventoryPrisma.journalEntry as unknown as {
      create: (args: unknown) => Promise<unknown>;
    };
    const origCreate = journalDelegate.create;
    journalDelegate.create = async () => {
      throw new Error("journal insert failed");
    };
    try {
      const res = await postTaxSettlementAction(undefined, settleFd({
        clientRequestId: "77777777-0000-4000-8000-0000000000c7",
      }));
      expect(res.ok).toBe(false);
    } finally {
      journalDelegate.create = origCreate;
    }
    expect(taxSettlementRows).toHaveLength(0);
    expect(journalEntryRows.filter((j) => j.sourceType === "TAX_SETTLEMENT")).toHaveLength(0);
    expect(auditLogRows).toHaveLength(auditsBefore);
  });

  it("handles the unique-constraint race by replaying the committed settlement", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    // A settlement with this clientRequestId already committed (e.g. a
    // concurrent request that won the race).
    pushTaxRow(taxSettlementRows, {
      companyId: CO, taxType: "PPN", period: "2026-06", amount: D(400),
      paidAt: new Date("2026-06-30"), cashAccountId: ACC.CASH, journalEntryId: null,
      clientRequestId: "77777777-0000-4000-8000-0000000000c8",
      createdById: "user-1",
    });

    const settlementDelegate = fakeInventoryPrisma.taxSettlement as unknown as {
      findFirst: (args: unknown) => Promise<unknown>;
    };
    const origFindFirst = settlementDelegate.findFirst;
    let calls = 0;
    // Simulate the race window: the in-transaction dedup check misses, then
    // the INSERT hits the unique index (create throws P2002 via the fake).
    settlementDelegate.findFirst = async (args: unknown) => {
      calls += 1;
      return calls === 1 ? null : origFindFirst(args);
    };
    try {
      const res = await postTaxSettlementAction(undefined, settleFd({
        amount: "400", clientRequestId: "77777777-0000-4000-8000-0000000000c8",
      }));
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.message).toContain("sudah tercatat");
    } finally {
      settlementDelegate.findFirst = origFindFirst;
    }
    // No duplicate settlement row, no extra settlement journal.
    expect(taxSettlementRows.filter((r) => r.clientRequestId === "77777777-0000-4000-8000-0000000000c8")).toHaveLength(1);
    expect(journalEntryRows.filter((j) => j.sourceType === "TAX_SETTLEMENT")).toHaveLength(0);
  });

  it("same request ID + different amount → CONFLICT, nothing written", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    await postTaxSettlementAction(undefined, settleFd({
      clientRequestId: "77777777-0000-4000-8000-0000000000d1",
    }));
    const journalsBefore = journalEntryRows.length;
    const auditsBefore = auditLogRows.length;

    const res = await postTaxSettlementAction(undefined, settleFd({
      amount: "999", clientRequestId: "77777777-0000-4000-8000-0000000000d1",
    }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("CONFLICT");
    expect(taxSettlementRows).toHaveLength(1);
    expect(journalEntryRows.length).toBe(journalsBefore);
    expect(auditLogRows.length).toBe(auditsBefore);
  });

  it("same request ID + different period → CONFLICT", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    await postTaxSettlementAction(undefined, settleFd({
      clientRequestId: "77777777-0000-4000-8000-0000000000d2",
    }));
    const res = await postTaxSettlementAction(undefined, settleFd({
      period: "2026-07", clientRequestId: "77777777-0000-4000-8000-0000000000d2",
    }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("CONFLICT");
    expect(taxSettlementRows).toHaveLength(1);
  });

  it("same request ID + different tax type → CONFLICT", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    await postTaxSettlementAction(undefined, settleFd({
      clientRequestId: "77777777-0000-4000-8000-0000000000d3",
    }));
    const res = await postTaxSettlementAction(undefined, settleFd({
      taxType: "PPH21", clientRequestId: "77777777-0000-4000-8000-0000000000d3",
    }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("CONFLICT");
    expect(taxSettlementRows).toHaveLength(1);
  });

  it("same request ID + different cash account → CONFLICT", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    const cash2 = "11111111-0000-4000-8000-0000000000b9";
    accountRows.push(makeAccount({ id: cash2, companyId: CO, name: "Bank", type: "ASSET" }));
    await postTaxSettlementAction(undefined, settleFd({
      clientRequestId: "77777777-0000-4000-8000-0000000000d4",
    }));
    const res = await postTaxSettlementAction(undefined, settleFd({
      cashAccountId: cash2, clientRequestId: "77777777-0000-4000-8000-0000000000d4",
    }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("CONFLICT");
    expect(taxSettlementRows).toHaveLength(1);
  });

  it("same request ID + different billing reference → CONFLICT", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    await postTaxSettlementAction(undefined, settleFd({
      billingCode: "KOD-001", clientRequestId: "77777777-0000-4000-8000-0000000000d5",
    }));
    const res = await postTaxSettlementAction(undefined, settleFd({
      billingCode: "KOD-999", clientRequestId: "77777777-0000-4000-8000-0000000000d5",
    }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("CONFLICT");
  });

  it("same request ID + different evidenceRef → CONFLICT", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    await postTaxSettlementAction(undefined, settleFd({
      evidenceRef: "Bukti-A", clientRequestId: "77777777-0000-4000-8000-0000000000e1",
    }));
    const res = await postTaxSettlementAction(undefined, settleFd({
      evidenceRef: "Bukti-B", clientRequestId: "77777777-0000-4000-8000-0000000000e1",
    }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("CONFLICT");
    expect(taxSettlementRows).toHaveLength(1);
  });

  it("null billing/evidence stored as NULL still replays an empty-string retry", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    await postTaxSettlementAction(undefined, settleFd({
      clientRequestId: "77777777-0000-4000-8000-0000000000e2",
    }));
    expect(taxSettlementRows[0].billingCode).toBeNull();
    const res = await postTaxSettlementAction(undefined, settleFd({
      clientRequestId: "77777777-0000-4000-8000-0000000000e2",
    }));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.message).toContain("sudah tercatat");
    expect(taxSettlementRows).toHaveLength(1);
  });

  it("equivalent Decimal representation replays successfully", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    await postTaxSettlementAction(undefined, settleFd({
      amount: "1000", clientRequestId: "77777777-0000-4000-8000-0000000000d6",
    }));
    const journalsBefore = journalEntryRows.length;
    const res = await postTaxSettlementAction(undefined, settleFd({
      amount: "1000.00", clientRequestId: "77777777-0000-4000-8000-0000000000d6",
    }));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.message).toContain("sudah tercatat");
    expect(taxSettlementRows).toHaveLength(1);
    expect(journalEntryRows.length).toBe(journalsBefore);
  });

  it("unrelated P2002 unique violation is not reported as a successful retry", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    const journalDelegate = fakeInventoryPrisma.journalEntry as unknown as {
      create: (args: unknown) => Promise<unknown>;
    };
    const origCreate = journalDelegate.create;
    journalDelegate.create = async () => {
      const err = new Error("Unique constraint failed") as Error & {
        code: string; meta: { target: string[] };
      };
      err.code = "P2002";
      err.meta = { target: ["journal_entries_company_id_entry_number_key"] };
      throw err;
    };
    try {
      const res = await postTaxSettlementAction(undefined, settleFd({
        clientRequestId: "77777777-0000-4000-8000-0000000000d7",
      }));
      expect(res.ok).toBe(false);
    } finally {
      journalDelegate.create = origCreate;
    }
    expect(taxSettlementRows).toHaveLength(0);
  });

  it("P2002 with meta.target naming the idempotency constraint replays on payload match", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    pushTaxRow(taxSettlementRows, {
      companyId: CO, taxType: "PPN", period: "2026-06", amount: D(400),
      paidAt: new Date("2026-06-30"), cashAccountId: ACC.CASH, journalEntryId: null,
      clientRequestId: "77777777-0000-4000-8000-0000000000e3",
      createdById: "user-1",
    });

    const settlementDelegate = fakeInventoryPrisma.taxSettlement as unknown as {
      findFirst: (args: unknown) => Promise<unknown>;
      create: (args: { data: Record<string, unknown> }) => Promise<unknown>;
    };
    const origFindFirst = settlementDelegate.findFirst;
    const origSettleCreate = settlementDelegate.create;
    let calls = 0;
    settlementDelegate.findFirst = async (args: unknown) => {
      calls += 1;
      return calls === 1 ? null : origFindFirst(args);
    };
    // Bypass the fake's own unique check so the P2002 under test comes from
    // the journal insert carrying explicit meta.target metadata.
    settlementDelegate.create = async (args: { data: Record<string, unknown> }) => {
      const row = { id: `race-${Math.random().toString(36).slice(2, 10)}`, ...args.data };
      taxSettlementRows.push(row as TaxRow);
      return row;
    };
    const journalDelegate = fakeInventoryPrisma.journalEntry as unknown as {
      create: (args: unknown) => Promise<unknown>;
    };
    const origJournalCreate = journalDelegate.create;
    journalDelegate.create = async () => {
      const err = new Error("Unique constraint failed") as Error & {
        code: string; meta: { target: string };
      };
      err.code = "P2002";
      err.meta = { target: "tax_settlements_company_id_client_request_id_key" };
      throw err;
    };
    try {
      const res = await postTaxSettlementAction(undefined, settleFd({
        amount: "400", clientRequestId: "77777777-0000-4000-8000-0000000000e3",
      }));
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.message).toContain("sudah tercatat");
    } finally {
      settlementDelegate.findFirst = origFindFirst;
      settlementDelegate.create = origSettleCreate;
      journalDelegate.create = origJournalCreate;
    }
    expect(taxSettlementRows).toHaveLength(1);
  });

  it("P2002 with meta.target array naming idempotency fields + mismatched payload → CONFLICT", async () => {
    seedPpnPeriodData();
    await postPpnAssessmentAction(undefined, fd({ period: "2026-06" }));
    pushTaxRow(taxSettlementRows, {
      companyId: CO, taxType: "PPN", period: "2026-06", amount: D(400),
      paidAt: new Date("2026-06-30"), cashAccountId: ACC.CASH, journalEntryId: null,
      clientRequestId: "77777777-0000-4000-8000-0000000000e4",
      createdById: "user-1",
    });

    const settlementDelegate = fakeInventoryPrisma.taxSettlement as unknown as {
      findFirst: (args: unknown) => Promise<unknown>;
      create: (args: { data: Record<string, unknown> }) => Promise<unknown>;
    };
    const origFindFirst = settlementDelegate.findFirst;
    const origSettleCreate = settlementDelegate.create;
    let calls = 0;
    settlementDelegate.findFirst = async (args: unknown) => {
      calls += 1;
      return calls === 1 ? null : origFindFirst(args);
    };
    settlementDelegate.create = async (args: { data: Record<string, unknown> }) => {
      const row = { id: `race-${Math.random().toString(36).slice(2, 10)}`, ...args.data };
      taxSettlementRows.push(row as TaxRow);
      return row;
    };
    const journalDelegate = fakeInventoryPrisma.journalEntry as unknown as {
      create: (args: unknown) => Promise<unknown>;
    };
    const origJournalCreate = journalDelegate.create;
    journalDelegate.create = async () => {
      const err = new Error("Unique constraint failed") as Error & {
        code: string; meta: { target: string[] };
      };
      err.code = "P2002";
      err.meta = { target: ["company_id", "client_request_id"] };
      throw err;
    };
    try {
      // Same key but amount 500 ≠ persisted 400 (and ≤ outstanding 600 so the
      // flow reaches the journal insert) → must be CONFLICT, not replay.
      const res = await postTaxSettlementAction(undefined, settleFd({
        amount: "500", clientRequestId: "77777777-0000-4000-8000-0000000000e4",
      }));
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe("CONFLICT");
    } finally {
      settlementDelegate.findFirst = origFindFirst;
      settlementDelegate.create = origSettleCreate;
      journalDelegate.create = origJournalCreate;
    }
    expect(taxSettlementRows).toHaveLength(1);
  });

  it("non-PPN settlement debits the mapped payable account", async () => {
    seedTaxAccounts();
    pushTaxRow(taxAssessmentRows, {
      companyId: CO, taxType: "PPH21", period: "2026-06", status: "POSTED",
      taxableBase: D(0), taxAmount: D(250000), details: null, ruleVersion: "V1",
      journalEntryId: null, assessedById: "user-1", assessedAt: new Date(),
    });
    const res = await postTaxSettlementAction(undefined, fd({
      taxType: "PPH21", period: "2026-06", amount: "250000",
      paidAt: "2026-06-30", cashAccountId: ACC.CASH, billingCode: "", evidenceRef: "",
      clientRequestId: "77777777-0000-4000-8000-0000000000c9",
    }));
    expect(res.ok).toBe(true);
    const j = journalEntryRows.find((x) => x.sourceType === "TAX_SETTLEMENT");
    const lines = journalEntryLineRows.filter((l) => l.journalEntryId === j!.id);
    expect(lines.find((l) => l.accountId === ACC.P21_PAY)!.debit.toString()).toBe("250000");
    expect(lines.find((l) => l.accountId === ACC.CASH)!.credit.toString()).toBe("250000");
    expect(lines.find((l) => l.accountId === ACC.IN_VAT)).toBeUndefined();
  });
});

describe("payroll", () => {
  const RUN_ID = "44444444-0000-4000-8000-000000000001";
  const EMP_ID = "55555555-0000-4000-8000-000000000001";

  const TER_RULE = {
    id: "rule-ter", ruleKey: "PPH21_TER", version: "PP-58-2023-PMK-168-2023",
    taxType: "PPH21", objectKey: "TER_A", rate: null, dppMethod: null, dppFactor: null,
    formula: { brackets: [[5400000, 0], [5650000, 0.0025], [null, 0.34]] },
    effectiveFrom: new Date("2024-01-01"), effectiveTo: null,
    legalBasis: "t", articleRef: null, sourceUrl: null, isActive: true, createdAt: new Date(),
  } as TaxRow;
  const P17_RULE = {
    id: "rule-p17", ruleKey: "PPH21_PASAL17", version: "UU-HPP-2021",
    taxType: "PPH21", objectKey: "ANNUAL", rate: null, dppMethod: null, dppFactor: null,
    formula: {
      ptkp: { TK0: 54000000 }, jabatanRate: 0.05, jabatanMax: 6000000,
      brackets: [[60000000, 0.05], [250000000, 0.15], [500000000, 0.25], [5000000000, 0.30], [null, 0.35]],
    },
    effectiveFrom: new Date("2022-01-01"), effectiveTo: null,
    legalBasis: "t", articleRef: null, sourceUrl: null, isActive: true, createdAt: new Date(),
  } as TaxRow;

  function seedPayrollBase() {
    seedTaxAccounts();
    taxRuleRowsFake.push(TER_RULE, P17_RULE);
    employeeTaxProfileRows.push({
      id: EMP_ID, companyId: CO, fullName: "Budi", npwp: null, identityNumber: null,
      ptkpStatus: "TK0", recipientType: "PERMANENT", isActive: true,
      effectiveFrom: null, effectiveTo: null, createdById: "user-1",
      createdAt: new Date(), updatedAt: new Date(),
    } as TaxRow);
  }

  it("December run uses annual reconciliation with pension deduction and snapshots", async () => {
    seedPayrollBase();
    const res = await postPayrollRunAction(undefined, fd({
      period: "2026-12",
      method: "TER_MONTHLY",
      notes: "",
      lines: JSON.stringify([{ employeeId: EMP_ID, grossAmount: "100000000", pensionContribution: "12000000" }]),
    }));
    expect(res.ok).toBe(true);

    const line = payrollLineRows[0];
    // PKP = 100jt − 5jt jabatan − 12jt pension = 83jt − 54jt PTKP = 29jt
    expect(Number(line.taxableIncome)).toBe(29000000);
    expect(Number(line.pph21Amount)).toBe(1450000);
    expect(Number(line.pensionContribution)).toBe(12000000);
    expect(line.ptkpStatus).toBe("TK0");
    expect(line.calculationMethod).toBe("ANNUAL_RECONCILE");
  });

  it("rejects payroll when the employee profile is not effective for the period", async () => {
    seedPayrollBase();
    employeeTaxProfileRows[0].effectiveFrom = new Date("2027-01-01");
    const res = await postPayrollRunAction(undefined, fd({
      period: "2026-06",
      notes: "",
      lines: JSON.stringify([{ employeeId: EMP_ID, grossAmount: "5000000" }]),
    }));
    expect(res.ok).toBe(false);
    expect(payrollRunRows).toHaveLength(0);
  });

  it("rejects pension contribution for NON_EMPLOYEE recipients", async () => {
    seedPayrollBase();
    employeeTaxProfileRows[0].recipientType = "NON_EMPLOYEE";
    const res = await postPayrollRunAction(undefined, fd({
      period: "2026-06",
      notes: "",
      lines: JSON.stringify([{ employeeId: EMP_ID, grossAmount: "5000000", pensionContribution: "100000" }]),
    }));
    expect(res.ok).toBe(false);
    expect(payrollRunRows).toHaveLength(0);
  });

  it("void reverses the payroll journal and preserves lines", async () => {
    seedPayrollBase();
    await postPayrollRunAction(undefined, fd({
      period: "2026-06",
      notes: "",
      lines: JSON.stringify([{ employeeId: EMP_ID, grossAmount: "5000000" }]),
    }));
    const run = payrollRunRows[0];
    run.id = RUN_ID;
    const linesBefore = payrollLineRows.length;

    const res = await voidPayrollRunAction(undefined, fd({ runId: RUN_ID, reason: "salah input" }));
    expect(res.ok).toBe(true);
    expect(payrollRunRows[0].status).toBe("VOIDED");
    expect(payrollLineRows).toHaveLength(linesBefore); // historical lines preserved
    const reversal = journalEntryRows.find((j) => j.sourceType === "PAYROLL_VOID");
    expect(reversal).toBeTruthy();
    expect(reversal!.sourceId).toBe(RUN_ID);
  });

  it("blocks payroll void when PPh 21 was already settled", async () => {
    seedPayrollBase();
    await postPayrollRunAction(undefined, fd({
      period: "2026-06",
      notes: "",
      lines: JSON.stringify([{ employeeId: EMP_ID, grossAmount: "5000000" }]),
    }));
    const run = payrollRunRows[0];
    run.id = RUN_ID;
    pushTaxRow(taxSettlementRows, {
      companyId: CO, taxType: "PPH21", period: "2026-06", amount: D(0),
      paidAt: new Date(), cashAccountId: ACC.CASH, createdById: "user-1",
    });
    const res = await voidPayrollRunAction(undefined, fd({ runId: RUN_ID, reason: "salah" }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("CONFLICT");
    expect(payrollRunRows[0].status).toBe("POSTED");
  });
});

describe("tax dashboard mapping completeness", () => {
  it("reports all 8 purposes missing when nothing is mapped", async () => {
    const d = await getTaxDashboard(CO);
    expect(d.missingMappings).toHaveLength(8);
    expect(d.mappingCount).toBe(0);
  });
});

describe("saveTaxAccountMappingAction leaf validation", () => {
  function mapFd(purpose: string, accountId: string) {
    return fd({ purpose, accountId });
  }

  it("accepts a valid active postable leaf asset account for INPUT_VAT", async () => {
    accountRows.push(makeAccount({ id: "11111111-0000-4000-8000-0000000000b1", companyId: CO, type: "ASSET", code: "1.1.05" }));
    const res = await saveTaxAccountMappingAction(undefined, mapFd("INPUT_VAT", "11111111-0000-4000-8000-0000000000b1"));
    expect(res.ok).toBe(true);
    expect(taxAccountMappingRows.some((m) => m.purpose === "INPUT_VAT" && m.accountId === "11111111-0000-4000-8000-0000000000b1")).toBe(true);
  });

  it("rejects a parent account even when isPostable=true", async () => {
    accountRows.push(
      makeAccount({ id: "11111111-0000-4000-8000-0000000000b2", companyId: CO, type: "LIABILITY", code: "2.1.02", isPostable: true }),
      makeAccount({ id: "11111111-0000-4000-8000-0000000000b3", companyId: CO, type: "LIABILITY", code: "2.1.02.1", parentId: "11111111-0000-4000-8000-0000000000b2" }),
    );
    const before = taxAccountMappingRows.length;
    const res = await saveTaxAccountMappingAction(undefined, mapFd("OUTPUT_VAT", "11111111-0000-4000-8000-0000000000b2"));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
    expect(taxAccountMappingRows.length).toBe(before);
    expect(auditLogRows.length).toBe(0);
  });

  it("rejects an inactive account", async () => {
    accountRows.push(makeAccount({ id: "11111111-0000-4000-8000-0000000000b4", companyId: CO, type: "ASSET", isActive: false }));
    const res = await saveTaxAccountMappingAction(undefined, mapFd("INPUT_VAT", "11111111-0000-4000-8000-0000000000b4"));
    expect(res.ok).toBe(false);
    expect(taxAccountMappingRows.length).toBe(0);
  });

  it("rejects a non-postable account", async () => {
    accountRows.push(makeAccount({ id: "11111111-0000-4000-8000-0000000000b5", companyId: CO, type: "ASSET", isPostable: false }));
    const res = await saveTaxAccountMappingAction(undefined, mapFd("INPUT_VAT", "11111111-0000-4000-8000-0000000000b5"));
    expect(res.ok).toBe(false);
    expect(taxAccountMappingRows.length).toBe(0);
  });

  it("rejects a wrong account type", async () => {
    accountRows.push(makeAccount({ id: "11111111-0000-4000-8000-0000000000b6", companyId: CO, type: "REVENUE" }));
    const res = await saveTaxAccountMappingAction(undefined, mapFd("INPUT_VAT", "11111111-0000-4000-8000-0000000000b6"));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
    expect(taxAccountMappingRows.length).toBe(0);
  });

  it("rejects an account belonging to another company", async () => {
    accountRows.push(makeAccount({ id: "11111111-0000-4000-8000-0000000000b7", companyId: "co-b", type: "ASSET" }));
    const res = await saveTaxAccountMappingAction(undefined, mapFd("INPUT_VAT", "11111111-0000-4000-8000-0000000000b7"));
    expect(res.ok).toBe(false);
    expect(taxAccountMappingRows.length).toBe(0);
  });

  it("accepts leaf liability and expense accounts for their purposes", async () => {
    accountRows.push(
      makeAccount({ id: "11111111-0000-4000-8000-0000000000b8", companyId: CO, type: "LIABILITY", code: "2.1.02" }),
      makeAccount({ id: "11111111-0000-4000-8000-0000000000b9", companyId: CO, type: "EXPENSE", code: "5.2.05" }),
    );
    const r1 = await saveTaxAccountMappingAction(undefined, mapFd("OUTPUT_VAT", "11111111-0000-4000-8000-0000000000b8"));
    const r2 = await saveTaxAccountMappingAction(undefined, mapFd("PPH_FINAL_EXPENSE", "11111111-0000-4000-8000-0000000000b9"));
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(taxAccountMappingRows).toHaveLength(2);
  });
});

describe("getTaxSettingsData leaf filtering", () => {
  it("excludes parent accounts from selectable tax mapping options", async () => {
    accountRows.push(
      makeAccount({ id: "11111111-0000-4000-8000-0000000000c1", companyId: CO, type: "ASSET", code: "1.1.05" }),
      makeAccount({ id: "11111111-0000-4000-8000-0000000000c2", companyId: CO, type: "ASSET", code: "1.1", isPostable: true }),
      makeAccount({ id: "11111111-0000-4000-8000-0000000000c3", companyId: CO, type: "ASSET", code: "1.1.09", parentId: "11111111-0000-4000-8000-0000000000c2" }),
    );
    const data = await getTaxSettingsData(CO);
    const ids = data.accounts.map((a) => a.id);
    expect(ids).toContain("11111111-0000-4000-8000-0000000000c1");
    expect(ids).not.toContain("11111111-0000-4000-8000-0000000000c2");
  });
});
