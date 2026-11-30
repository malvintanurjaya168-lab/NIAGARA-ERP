import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  calculatePph21Annual,
  calculatePph23,
  calculatePphFinal,
  calculatePpnLine,
  calculatePpnPeriod,
  calculateTerHarian,
  calculateTerMonthly,
  terCategoryForPtkp,
  type TaxRuleRow,
} from "@/lib/tax/engine";

const D = (v: string | number) => new Prisma.Decimal(v);
const ON = new Date("2026-06-15T00:00:00Z");

function rule(partial: Partial<TaxRuleRow>): TaxRuleRow {
  return {
    ruleKey: "X", version: "V1", taxType: "T", objectKey: "O",
    rate: null, dppMethod: null, dppFactor: null, formula: null,
    effectiveFrom: new Date("2025-01-01"), effectiveTo: null,
    ...partial,
  };
}

const PPN_RULES: TaxRuleRow[] = [
  rule({ ruleKey: "PPN_OUTPUT", taxType: "PPN", objectKey: "STANDARD", version: "PMK-131-2024",
    rate: D("0.12"), dppMethod: "DPP_NILAI_LAIN", dppFactor: D("0.9166666666666667"),
    effectiveFrom: new Date("2025-01-01") }),
  rule({ ruleKey: "PPN_OUTPUT", taxType: "PPN", objectKey: "LUXURY", version: "PMK-131-2024",
    rate: D("0.12"), dppMethod: "ACTUAL", effectiveFrom: new Date("2025-01-01") }),
];

const TER_A = rule({ ruleKey: "PPH21_TER", taxType: "PPH21", objectKey: "TER_A", version: "PP-58-2023-PMK-168-2023",
  formula: { brackets: [[5400000, 0], [5650000, 0.0025], [5950000, 0.005], [6300000, 0.0075], [null, 0.34]] } });
const TER_B = rule({ ruleKey: "PPH21_TER", taxType: "PPH21", objectKey: "TER_B", version: "PP-58-2023-PMK-168-2023",
  formula: { brackets: [[6200000, 0], [6500000, 0.0025], [null, 0.34]] } });
const TER_C = rule({ ruleKey: "PPH21_TER", taxType: "PPH21", objectKey: "TER_C", version: "PP-58-2023-PMK-168-2023",
  formula: { brackets: [[6600000, 0], [6950000, 0.0025], [null, 0.34]] } });
const P17 = rule({ ruleKey: "PPH21_PASAL17", taxType: "PPH21", objectKey: "ANNUAL", version: "UU-HPP-2021",
  formula: {
    ptkp: { TK0: 54000000 }, jabatanRate: 0.05, jabatanMax: 6000000,
    brackets: [[60000000, 0.05], [250000000, 0.15], [500000000, 0.25], [5000000000, 0.30], [null, 0.35]],
  } });
const PPH_FINAL = rule({ ruleKey: "PPH_FINAL_UMKM", taxType: "PPH_FINAL", objectKey: "MONTHLY_TURNOVER",
  version: "PP-55-2022-PP-20-2026", rate: D("0.005"),
  formula: { annualThreshold: 4800000000, individualExemptionAnnual: 500000000, coopMaxYears: 4 },
  effectiveFrom: new Date("2022-01-01") });
const PPH23_RULES: TaxRuleRow[] = [
  rule({ ruleKey: "PPH23", taxType: "PPH23", objectKey: "SERVICE_TECHNICAL", version: "UU-HPP-2021",
    rate: D("0.02"), formula: { noNpwpMultiplier: 2 } }),
  rule({ ruleKey: "PPH23", taxType: "PPH23", objectKey: "ROYALTY", version: "UU-HPP-2021",
    rate: D("0.15"), formula: { noNpwpMultiplier: 2 } }),
];

describe("PPN", () => {
  it("STANDARD exclusive price: effective 11% via DPP Nilai Lain", () => {
    const r = calculatePpnLine({ price: D(100000), taxCategory: "STANDARD", priceIncludesVat: false, rules: PPN_RULES, on: ON });
    // DPP = 100000 × 11/12 = 91666.67; VAT = 91666.67 × 12% = 11000.00
    expect(r.net.toString()).toBe("100000");
    expect(r.vat.toString()).toBe("11000");
    expect(r.gross.toString()).toBe("111000");
    expect(r.dppMethod).toBe("DPP_NILAI_LAIN");
  });

  it("STANDARD inclusive price extracts VAT", () => {
    const r = calculatePpnLine({ price: D(111000), taxCategory: "STANDARD", priceIncludesVat: true, rules: PPN_RULES, on: ON });
    expect(r.net.toString()).toBe("100000");
    expect(r.vat.toString()).toBe("11000");
    expect(r.gross.toString()).toBe("111000");
  });

  it("LUXURY uses full 12% DPP", () => {
    const r = calculatePpnLine({ price: D(100000), taxCategory: "LUXURY", priceIncludesVat: false, rules: PPN_RULES, on: ON });
    expect(r.vat.toString()).toBe("12000");
    expect(r.dppMethod).toBe("ACTUAL");
  });

  it("EXEMPT and NON_TAXABLE produce zero VAT", () => {
    for (const cat of ["EXEMPT", "NON_TAXABLE"]) {
      const r = calculatePpnLine({ price: D(50000), taxCategory: cat, priceIncludesVat: false, rules: PPN_RULES, on: ON });
      expect(r.vat.toString()).toBe("0");
      expect(r.gross.toString()).toBe("50000");
    }
  });

  it("missing effective rule on a taxable supply fails closed", () => {
    expect(() =>
      calculatePpnLine({ price: D(50000), taxCategory: "STANDARD", priceIncludesVat: false, rules: [], on: ON }),
    ).toThrow(/Aturan PPN/);
  });

  it("unknown tax category is rejected, never treated as STANDARD", () => {
    expect(() =>
      calculatePpnLine({ price: D(50000), taxCategory: "NOT_COLLECTED", priceIncludesVat: false, rules: PPN_RULES, on: ON }),
    ).toThrow(/tidak didukung/);
  });
});

describe("PPN period position", () => {
  it("output exceeds input → net payable", () => {
    const r = calculatePpnPeriod({ outputVat: D(1000), recoverableInputVat: D(300), openingCarryForward: D(0) });
    expect(r.applied.toString()).toBe("300");
    expect(r.netPayable.toString()).toBe("700");
    expect(r.closingCarryForward.toString()).toBe("0");
  });

  it("input exceeds output → carry-forward preserved, never negative", () => {
    const r = calculatePpnPeriod({ outputVat: D(100), recoverableInputVat: D(400), openingCarryForward: D(50) });
    expect(r.applied.toString()).toBe("100");
    expect(r.netPayable.toString()).toBe("0");
    expect(r.closingCarryForward.toString()).toBe("350");
  });

  it("carry-forward chains across periods", () => {
    const p1 = calculatePpnPeriod({ outputVat: D(0), recoverableInputVat: D(500), openingCarryForward: D(0) });
    expect(p1.closingCarryForward.toString()).toBe("500");
    const p2 = calculatePpnPeriod({ outputVat: D(200), recoverableInputVat: D(0), openingCarryForward: p1.closingCarryForward });
    expect(p2.netPayable.toString()).toBe("0");
    expect(p2.closingCarryForward.toString()).toBe("300");
  });
});

describe("PPh Final UMKM", () => {
  const base = {
    entityType: "WP_OP", registrationDate: new Date("2024-01-01"), period: "2026-06",
    monthlyTurnover: D(100_000_000), companyTurnoverYtd: D(600_000_000),
    externalTurnoverYtd: D(0), spouseTurnoverYtd: D(0),
    externalConfirmed: true, rules: [PPH_FINAL], on: ON,
  };

  it("0.5% on monthly turnover above Rp500jt exemption", () => {
    const r = calculatePphFinal(base);
    expect(r.eligible).toBe(true);
    expect(r.taxAmount.toString()).toBe("500000");
    expect(r.exemptionApplied).toBe(false);
  });

  it("WP_OP fully exempt when annual turnover ≤ Rp500jt", () => {
    const r = calculatePphFinal({ ...base, companyTurnoverYtd: D(400_000_000) });
    expect(r.taxAmount.toString()).toBe("0");
    expect(r.exemptionApplied).toBe(true);
  });

  it("PT_OP gets no individual exemption", () => {
    const r = calculatePphFinal({ ...base, entityType: "PT_OP", companyTurnoverYtd: D(300_000_000) });
    expect(r.taxAmount.toString()).toBe("500000");
    expect(r.exemptionApplied).toBe(false);
  });

  it("CV/PT entity type is ineligible under PP 20/2026", () => {
    const r = calculatePphFinal({ ...base, entityType: "PT" });
    expect(r.eligible).toBe(false);
    expect(r.taxAmount.toString()).toBe("0");
    expect(r.reasons.length).toBeGreaterThan(0);
  });

  it("aggregated turnover over Rp4.8B flags threshold breach", () => {
    const r = calculatePphFinal({
      ...base,
      companyTurnoverYtd: D(4_000_000_000),
      externalTurnoverYtd: D(1_000_000_000),
    });
    expect(r.flags.some((f) => f.includes("4,8 Miliar"))).toBe(true);
  });

  it("koperasi beyond 4 years is ineligible", () => {
    const r = calculatePphFinal({
      ...base, entityType: "KOPERASI", registrationDate: new Date("2020-01-01"),
    });
    expect(r.eligible).toBe(false);
  });

  it("unconfirmed external turnover is flagged", () => {
    const r = calculatePphFinal({ ...base, externalConfirmed: false });
    expect(r.flags.some((f) => f.includes("eksternal"))).toBe(true);
    expect(r.requiresConfirmation).toBe(true);
  });

  it("WP_OP/PT_OP always require OWNER confirmation (PP 20/2026 exceptions)", () => {
    const r = calculatePphFinal(base);
    expect(r.requiresConfirmation).toBe(true);
    expect(r.flags.some((f) => f.includes("Pengecualian subjek"))).toBe(true);
  });

  it("threshold breach blocks automatic posting until confirmed", () => {
    const r = calculatePphFinal({
      ...base,
      companyTurnoverYtd: D(4_000_000_000),
      externalTurnoverYtd: D(1_000_000_000),
    });
    expect(r.requiresConfirmation).toBe(true);
  });

  it("missing registration date on KOPERASI → manual review, not silent pass", () => {
    const r = calculatePphFinal({ ...base, entityType: "KOPERASI", registrationDate: null });
    expect(r.eligible).toBe(true);
    expect(r.requiresConfirmation).toBe(true);
    expect(r.flags.some((f) => f.includes("pendirian"))).toBe(true);
  });

  it("period before eligibility start year is ineligible", () => {
    const r = calculatePphFinal({
      ...base, period: "2025-06", companyTurnoverYtd: D(100_000_000),
      registrationDate: new Date("2025-03-01"),
    });
    // registered 2025 → eligible from 2025; 2025-06 is fine actually.
    // use earlier period instead:
    const r2 = calculatePphFinal({
      ...base, period: "2024-06", companyTurnoverYtd: D(100_000_000),
      registrationDate: new Date("2025-03-01"),
    });
    expect(r.eligible).toBe(true);
    expect(r2.eligible).toBe(false);
    expect(r2.reasons.some((x) => x.includes("eligible"))).toBe(true);
  });
});

describe("PPh 21", () => {
  const rules = [TER_A, TER_B, TER_C, P17];

  it("maps PTKP to TER category", () => {
    expect(terCategoryForPtkp("TK0")).toBe("TER_A");
    expect(terCategoryForPtkp("K1")).toBe("TER_B");
    expect(terCategoryForPtkp("K3")).toBe("TER_C");
    expect(terCategoryForPtkp("XX")).toBeNull();
  });

  it("TER A flat rate: 5jt → 0%", () => {
    const r = calculateTerMonthly({ gross: D(5_000_000), ptkp: "TK0", rules, on: ON });
    expect(r.tax.toString()).toBe("0");
    expect(r.terCategory).toBe("TER_A");
  });

  it("TER A: 6jt → 0.75% of gross (bracket 5.95–6.3jt)", () => {
    const r = calculateTerMonthly({ gross: D(6_000_000), ptkp: "TK0", rules, on: ON });
    expect(r.tax.toString()).toBe("45000");
  });

  it("TER B boundary differs from TER A", () => {
    const a = calculateTerMonthly({ gross: D(6_000_000), ptkp: "TK0", rules, on: ON });
    const b = calculateTerMonthly({ gross: D(6_000_000), ptkp: "K1", rules, on: ON });
    expect(a.tax.toString()).toBe("45000");
    expect(b.tax.toString()).toBe("0"); // 6jt < 6.2jt first TER B bound
  });

  it("TER harian thresholds", () => {
    expect(calculateTerHarian(D(400_000)).tax.toString()).toBe("0");
    expect(calculateTerHarian(D(1_000_000)).tax.toString()).toBe("5000");
    expect(calculateTerHarian(D(3_000_000)).method).toBe("MANUAL_REVIEW");
  });

  it("annual Pasal 17: TK0 100jt gross → correct progressive tax", () => {
    // PKP = 100jt − 5jt jabatan = 95jt; − PTKP 54jt = 41jt taxable
    // tax = 41jt × 5% = 2.050.000
    const r = calculatePph21Annual({ annualGross: D(100_000_000), ptkp: "TK0", rules, on: ON });
    expect(r.taxableIncome.toString()).toBe("41000000");
    expect(r.tax.toString()).toBe("2050000");
  });

  it("annual Pasal 17 caps biaya jabatan at 6jt", () => {
    // gross 200jt → jabatan capped 6jt; PKP 194jt − 54jt = 140jt
    // tax = 60jt×5% + 80jt×15% = 3jt + 12jt = 15jt
    const r = calculatePph21Annual({ annualGross: D(200_000_000), ptkp: "TK0", rules, on: ON });
    expect(r.tax.toString()).toBe("15000000");
  });

  it("pension contribution reduces PKP in annual reconciliation", () => {
    // gross 100jt − jabatan 5jt − pension 12jt = 83jt PKP − 54jt PTKP = 29jt
    // tax = 29jt × 5% = 1.450.000
    const r = calculatePph21Annual({
      annualGross: D(100_000_000), ptkp: "TK0", pensionContribution: D(12_000_000), rules, on: ON,
    });
    expect(r.taxableIncome.toString()).toBe("29000000");
    expect(r.tax.toString()).toBe("1450000");
  });
});

describe("PPh 23", () => {
  it("2% service with NPWP", () => {
    const r = calculatePph23({ objectKey: "SERVICE_TECHNICAL", base: D(10_000_000), hasNpwp: true, rules: PPH23_RULES, on: ON })!;
    expect(r.tax.toString()).toBe("200000");
    expect(r.rate.toString()).toBe("0.02");
  });

  it("no NPWP doubles the rate", () => {
    const r = calculatePph23({ objectKey: "SERVICE_TECHNICAL", base: D(10_000_000), hasNpwp: false, rules: PPH23_RULES, on: ON })!;
    expect(r.tax.toString()).toBe("400000");
  });

  it("15% royalty object", () => {
    const r = calculatePph23({ objectKey: "ROYALTY", base: D(1_000_000), hasNpwp: true, rules: PPH23_RULES, on: ON })!;
    expect(r.tax.toString()).toBe("150000");
  });

  it("unknown object → null (fail closed)", () => {
    expect(calculatePph23({ objectKey: "NOPE", base: D(1), hasNpwp: true, rules: PPH23_RULES, on: ON })).toBeNull();
  });
});
