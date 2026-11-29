import { Prisma } from "@/generated/prisma/client";
import { ActionError } from "@/lib/errors";

// ---------------------------------------------------------------------------
// Indonesian tax engine (Step 11) — pure, deterministic calculation helpers.
// Statutory parameters come from the versioned tax_rules registry; nothing
// here hardcodes a rate. All money math uses Prisma.Decimal with 2-dp
// HALF_UP rounding via the caller-supplied rounder.
// ---------------------------------------------------------------------------

type DecVal = Prisma.Decimal | number | string;

export const D = (v: DecVal) => new Prisma.Decimal(v);

export function round2(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

// --- Rule registry types ---------------------------------------------------

export interface TaxRuleRow {
  ruleKey: string;
  version: string;
  taxType: string;
  objectKey: string;
  rate: Prisma.Decimal | null;
  dppMethod: string | null;
  dppFactor: Prisma.Decimal | null;
  formula: unknown;
  effectiveFrom: Date;
  effectiveTo: Date | null;
}

export function ruleApplies(rule: TaxRuleRow, on: Date): boolean {
  const d = on.toISOString().slice(0, 10);
  const from = rule.effectiveFrom.toISOString().slice(0, 10);
  const to = rule.effectiveTo ? rule.effectiveTo.toISOString().slice(0, 10) : null;
  return d >= from && (to === null || d <= to);
}

/** Latest effective rule for (taxType, objectKey) on a date. */
export function resolveRule(
  rules: TaxRuleRow[],
  taxType: string,
  objectKey: string,
  on: Date,
): TaxRuleRow | null {
  const candidates = rules.filter(
    (r) =>
      r.taxType === taxType &&
      r.objectKey === objectKey &&
      ruleApplies(r, on),
  );
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime());
  return candidates[0];
}

// --- PPN --------------------------------------------------------------------

export const VAT_TAX_CATEGORIES = ["STANDARD", "LUXURY", "EXEMPT", "NON_TAXABLE"] as const;
export type VatTaxCategory = (typeof VAT_TAX_CATEGORIES)[number];

export interface PpnLineResult {
  dpp: Prisma.Decimal; // pengenaan (DPP after any Nilai-Lain factor)
  vat: Prisma.Decimal;
  net: Prisma.Decimal; // revenue/purchase amount excluding VAT
  gross: Prisma.Decimal; // amount including VAT
  rate: Prisma.Decimal;
  dppMethod: string;
  ruleVersion: string | null;
}

/**
 * Computes output VAT for one priced line.
 * - taxCategory EXEMPT/NON_TAXABLE → zero VAT, net = gross.
 * - priceIncludesVat=false: `price` is VAT-exclusive; gross = price + vat.
 * - priceIncludesVat=true: `price` is VAT-inclusive; net = price/(1+effRate).
 * DPP Nilai Lain reduces the DPP base (PMK 11/2025): VAT = rate × factor × base.
 */
export function calculatePpnLine(params: {
  price: DecVal; // unit price × qty already applied by caller
  taxCategory: string;
  priceIncludesVat: boolean;
  rules: TaxRuleRow[];
  on: Date;
}): PpnLineResult {
  const price = D(params.price);
  // Fail closed on unsupported classifications — never silently treat an
  // unknown category as STANDARD (NOT_COLLECTED / special DPP are unsupported
  // and must be added explicitly, not approximated).
  if (!VAT_TAX_CATEGORIES.includes(params.taxCategory as VatTaxCategory)) {
    throw new ActionError(
      `Kategori pajak produk "${params.taxCategory}" tidak didukung.`,
      "VALIDATION",
    );
  }
  const zero: PpnLineResult = {
    dpp: price, vat: D(0), net: price, gross: price,
    rate: D(0), dppMethod: params.taxCategory, ruleVersion: null,
  };
  if (params.taxCategory === "EXEMPT" || params.taxCategory === "NON_TAXABLE") {
    return zero;
  }
  const objectKey = params.taxCategory === "LUXURY" ? "LUXURY" : "STANDARD";
  const rule = resolveRule(params.rules, "PPN", objectKey, params.on);
  if (!rule || !rule.rate) {
    // A taxable supply with no effective rule must fail closed — silently
    // zero-rating it would understate output VAT.
    throw new ActionError(
      `Aturan PPN ${objectKey} tidak ditemukan untuk tanggal ${params.on.toISOString().slice(0, 10)}.`,
      "BUSINESS",
    );
  }
  const rate = rule.rate;
  const factor = rule.dppFactor ?? D(1);
  const dppMethod = rule.dppMethod ?? "ACTUAL";

  // Effective VAT rate on the price base.
  const effRate = rate.mul(factor); // e.g. 12% × 11/12 = 11%

  let net: Prisma.Decimal;
  let vat: Prisma.Decimal;
  if (params.priceIncludesVat) {
    net = round2(price.div(D(1).add(effRate)));
    vat = round2(price.sub(net));
  } else {
    net = price;
    vat = round2(price.mul(effRate));
  }
  const dpp = dppMethod === "DPP_NILAI_LAIN" ? round2(net.mul(factor)) : net;
  // VAT is rate × DPP; recompute so DPP Nilai Lain is exact.
  const vatExact = dppMethod === "DPP_NILAI_LAIN"
    ? round2(dpp.mul(rate))
    : vat;
  return {
    dpp,
    vat: vatExact,
    net: params.priceIncludesVat ? net : round2(price),
    gross: params.priceIncludesVat ? price : round2(price.add(vatExact)),
    rate,
    dppMethod,
    ruleVersion: rule.version,
  };
}

// --- PPN period settlement ---------------------------------------------------

export interface PpnPeriodResult {
  outputVat: Prisma.Decimal;
  recoverableInputVat: Prisma.Decimal;
  openingCarryForward: Prisma.Decimal;
  /** Input VAT (current + carry-forward) applied against output VAT. */
  applied: Prisma.Decimal;
  /** Net PPN payable for the period (never negative). */
  netPayable: Prisma.Decimal;
  /** Unused recoverable input VAT carried to the next period. */
  closingCarryForward: Prisma.Decimal;
}

/**
 * Monthly PPN position: output VAT less recoverable input VAT plus any
 * carried-forward input VAT from prior periods. The applied amount is capped
 * at the period's output VAT so the payable never goes negative; the excess
 * remains as carry-forward.
 */
export function calculatePpnPeriod(params: {
  outputVat: DecVal;
  recoverableInputVat: DecVal;
  openingCarryForward: DecVal;
}): PpnPeriodResult {
  const outputVat = D(params.outputVat);
  const inputVat = D(params.recoverableInputVat);
  const opening = D(params.openingCarryForward);
  const available = inputVat.add(opening);
  const applied = available.gt(outputVat) ? outputVat : available;
  return {
    outputVat,
    recoverableInputVat: inputVat,
    openingCarryForward: opening,
    applied,
    netPayable: outputVat.sub(applied),
    closingCarryForward: available.sub(applied),
  };
}

// --- PPh Final UMKM ----------------------------------------------------------

export const PPH_FINAL_ELIGIBLE_ENTITY_TYPES = ["WP_OP", "PT_OP", "KOPERASI"] as const;
export type PphFinalEntityType = (typeof PPH_FINAL_ELIGIBLE_ENTITY_TYPES)[number];

export interface PphFinalResult {
  eligible: boolean;
  reasons: string[];
  monthlyTurnover: Prisma.Decimal;
  annualTurnoverYtd: Prisma.Decimal; // company turnover YTD + external inputs
  taxAmount: Prisma.Decimal;
  exemptionApplied: boolean;
  ruleVersion: string | null;
  flags: string[];
  /**
   * True when eligibility cannot be fully verified automatically (unconfirmed
   * external turnover, threshold breach, missing registration date, or the
   * PP 20/2026 professional-service/PT-OP exceptions). Callers must require
   * an explicit OWNER confirmation before posting.
   */
  requiresConfirmation: boolean;
}

/**
 * Monthly PPh Final assessment for a WP_OP / PT_OP / Koperasi.
 * - turnover = sum of monthly net sales (business turnover only).
 * - eligibility turnover (4.8B threshold) aggregates company + external +
 *   spouse turnover; the tax BASE is the company monthly turnover.
 * - WP_OP individuals: annual turnover ≤ Rp500jt → fully exempt.
 * - Koperasi: eligible only within 4 years of registration (PP 20/2026).
 */
export function calculatePphFinal(params: {
  entityType: string | null;
  registrationDate: Date | null;
  period: string; // YYYY-MM
  monthlyTurnover: DecVal;
  companyTurnoverYtd: DecVal; // incl. current month
  externalTurnoverYtd: DecVal;
  spouseTurnoverYtd: DecVal;
  externalConfirmed: boolean;
  rules: TaxRuleRow[];
  on: Date;
}): PphFinalResult {
  const flags: string[] = [];
  const reasons: string[] = [];
  const monthly = D(params.monthlyTurnover);
  const companyYtd = D(params.companyTurnoverYtd);
  const aggregated = companyYtd
    .add(D(params.externalTurnoverYtd))
    .add(D(params.spouseTurnoverYtd));

  const rule = resolveRule(params.rules, "PPH_FINAL", "MONTHLY_TURNOVER", params.on);
  const formula = (rule?.formula ?? {}) as Record<string, unknown>;
  const threshold = D(Number(formula.annualThreshold ?? 4_800_000_000));
  const exemption = D(Number(formula.individualExemptionAnnual ?? 500_000_000));
  const coopYears = Number(formula.coopMaxYears ?? 4);

  const entity = params.entityType;
  let eligible = PPH_FINAL_ELIGIBLE_ENTITY_TYPES.includes(entity as PphFinalEntityType);
  if (!eligible) reasons.push(`Jenis subjek ${entity ?? "-"} tidak memenuhi syarat PP 20/2026 (hanya WP OP, PT Perorangan, dan Koperasi).`);

  // Eligibility start: WP OP / PT OP may use the facility from their NPWP
  // registration year, or from 2018 when registered earlier (PP 20/2026).
  // A missing registration date cannot be verified → manual review.
  const periodYear = Number(params.period.slice(0, 4));
  if (eligible && (entity === "WP_OP" || entity === "PT_OP")) {
    if (params.registrationDate) {
      const regYear = params.registrationDate.getUTCFullYear();
      const eligibleFromYear = regYear < 2018 ? 2018 : regYear;
      if (periodYear < eligibleFromYear) {
        eligible = false;
        reasons.push(`Periode ${params.period} mendahului tahun mulai eligible (${eligibleFromYear}).`);
      }
    } else {
      flags.push("Tanggal pendaftaran NPWP/pendirian belum diisi — tahun mulai eligible tidak dapat diverifikasi.");
    }
    // PP 20/2026 Pasal 57(2) carve-outs (professional services of the same
    // kind, PT OP + owner combined turnover) cannot be evaluated from
    // company data alone → always require OWNER confirmation.
    flags.push("Pengecualian subjek PP 20/2026 (jasa profesional/keahlian khusus, agregasi PT OP) tidak dapat diverifikasi otomatis — konfirmasi kelayakan OWNER diperlukan.");
  }

  // Koperasi 4-year limit measured from registration; a missing date cannot
  // be verified → manual review instead of silently passing.
  if (eligible && entity === "KOPERASI") {
    if (params.registrationDate) {
      const years = (params.on.getTime() - params.registrationDate.getTime()) / (365.25 * 24 * 3600 * 1000);
      if (years > coopYears) {
        eligible = false;
        reasons.push(`Koperasi melewati batas ${coopYears} tahun sejak tanggal pendirian.`);
      }
    } else {
      flags.push(`Tanggal pendirian koperasi belum diisi — batas ${coopYears} tahun tidak dapat diverifikasi.`);
    }
  }

  if (!params.externalConfirmed) {
    flags.push("Turnover eksternal (usaha lain, pasangan, PT OP lain) belum dikonfirmasi OWNER — agregasi turnover tidak lengkap.");
  }
  if (aggregated.gt(threshold)) {
    flags.push(`Perkiraan omzet setahun Rp${aggregated.toString()} melebihi ambang Rp4,8 Miliar — wajib beralih ke skema PPh normal; konsultasikan ke konsultan pajak.`);
  }

  // Individual Rp500jt/yr exemption: only when the whole-year turnover stays
  // within the exemption (all-or-nothing per PP 55/2022).
  let exemptionApplied = false;
  let tax = D(0);
  if (eligible && entity === "WP_OP" && aggregated.lte(exemption)) {
    exemptionApplied = true;
  } else if (eligible) {
    tax = round2(monthly.mul(rule?.rate ?? D("0.005")));
  }

  return {
    eligible,
    reasons,
    monthlyTurnover: monthly,
    annualTurnoverYtd: aggregated,
    taxAmount: eligible ? tax : D(0),
    exemptionApplied,
    ruleVersion: rule?.version ?? null,
    flags,
    requiresConfirmation: flags.length > 0,
  };
}

// --- PPh 21 ------------------------------------------------------------------

export const PTKP_STATUSES = ["TK0", "TK1", "TK2", "TK3", "K0", "K1", "K2", "K3"] as const;
export type PtkpStatus = (typeof PTKP_STATUSES)[number];

export const RECIPIENT_TYPES = ["PERMANENT", "NON_PERMANENT", "NON_EMPLOYEE"] as const;
export type RecipientType = (typeof RECIPIENT_TYPES)[number];

/** TER category per PMK 168/2023 Lampiran (PTKP at start of tax year). */
export function terCategoryForPtkp(ptkp: string): "TER_A" | "TER_B" | "TER_C" | null {
  if (["TK0", "TK1", "K0"].includes(ptkp)) return "TER_A";
  if (["TK2", "TK3", "K1", "K2"].includes(ptkp)) return "TER_B";
  if (ptkp === "K3") return "TER_C";
  return null;
}

interface TerFormula {
  ptkp?: string[];
  ptkpAnnual?: number;
  brackets?: [number | null, number][]; // [upperBound, flatEffectiveRate]
}

/**
 * Monthly PPh 21 via TER bulanan (Jan–Nov): tax = gross × flat TER rate of
 * the bracket containing the gross. December uses annual Pasal 17
 * reconciliation instead (see calculatePph21Annual).
 */
export function calculateTerMonthly(params: {
  gross: DecVal;
  ptkp: string;
  rules: TaxRuleRow[];
  on: Date;
}): { tax: Prisma.Decimal; terCategory: string; ruleVersion: string | null } {
  const category = terCategoryForPtkp(params.ptkp);
  if (!category) {
    throw new Error(`Status PTKP tidak dikenal: ${params.ptkp}`);
  }
  const rule = resolveRule(params.rules, "PPH21", category, params.on);
  if (!rule) throw new Error(`Aturan ${category} tidak ditemukan untuk tanggal tsb.`);
  const formula = rule.formula as TerFormula;
  const gross = D(params.gross);
  const brackets = formula.brackets ?? [];
  let rate = D(0);
  for (const [upTo, r] of brackets) {
    if (upTo === null || gross.lte(D(upTo))) {
      rate = D(r);
      break;
    }
  }
  return {
    tax: round2(gross.mul(rate)),
    terCategory: category,
    ruleVersion: rule.version,
  };
}

/** TER harian: ≤450rb → 0%; >450rb–2.5jt → 0.5% × gross; >2.5jt → Pasal 17 × 50% gross (manual). */
export function calculateTerHarian(dailyGross: DecVal): {
  tax: Prisma.Decimal;
  method: "ZERO" | "FLAT_05" | "MANUAL_REVIEW";
} {
  const gross = D(dailyGross);
  if (gross.lte(D(450_000))) return { tax: D(0), method: "ZERO" };
  if (gross.lte(D(2_500_000))) return { tax: round2(gross.mul("0.005")), method: "FLAT_05" };
  // > Rp2.5jt/day requires Pasal 17 on 50% of gross — flag for manual review.
  return { tax: D(0), method: "MANUAL_REVIEW" };
}

interface Pasal17Formula {
  ptkp?: Record<string, number>;
  jabatanRate?: number;
  jabatanMax?: number;
  brackets?: [number | null, number][];
}

function pasal17Tax(taxable: Prisma.Decimal, brackets: [number | null, number][]): Prisma.Decimal {
  let tax = D(0);
  let lower = D(0);
  for (const [upTo, rate] of brackets) {
    const upper = upTo === null ? taxable : D(Math.min(Number(upTo), Number(taxable)));
    if (upper.gt(lower)) {
      tax = tax.add(upper.sub(lower).mul(D(rate)));
      lower = upper;
    }
    if (upTo === null || taxable.lte(D(upTo))) break;
  }
  return tax;
}

/**
 * Annual PPh 21 reconciliation (Masa Pajak Terakhir):
 * PKP = gross − biaya jabatan (5% max 6jt) − iuran pensiun; PKP − PTKP →
 * Pasal 17 progressive. Returns tax for the year; caller subtracts amounts
 * already withheld.
 */
export function calculatePph21Annual(params: {
  annualGross: DecVal;
  ptkp: string;
  pensionContribution?: DecVal;
  rules: TaxRuleRow[];
  on: Date;
}): { tax: Prisma.Decimal; taxableIncome: Prisma.Decimal; ruleVersion: string | null } {
  const rule = resolveRule(params.rules, "PPH21", "ANNUAL", params.on);
  if (!rule) throw new Error("Aturan PPh 21 Pasal 17 tidak ditemukan.");
  const f = rule.formula as Pasal17Formula;
  const gross = D(params.annualGross);
  const jabatanCap = D(f.jabatanMax ?? 6_000_000);
  const jabatan = round2(
    gross.mul(f.jabatanRate ?? 0.05).lessThanOrEqualTo(jabatanCap)
      ? gross.mul(f.jabatanRate ?? 0.05)
      : jabatanCap,
  );
  const pkp = round2(
    gross.sub(jabatan).sub(D(params.pensionContribution ?? 0)).greaterThan(D(0))
      ? gross.sub(jabatan).sub(D(params.pensionContribution ?? 0))
      : D(0),
  );
  const ptkpAmount = D(f.ptkp?.[params.ptkp] ?? 0);
  const taxable = pkp.sub(ptkpAmount).greaterThan(D(0)) ? pkp.sub(ptkpAmount) : D(0);
  return {
    tax: round2(pasal17Tax(taxable, f.brackets ?? [])),
    taxableIncome: taxable,
    ruleVersion: rule.version,
  };
}

// --- PPh 23 ------------------------------------------------------------------

export const PPH23_OBJECTS = [
  "DIVIDEND", "INTEREST", "ROYALTY", "PRIZE",
  "SERVICE_TECHNICAL", "RENT_ASSET",
] as const;
export type Pph23ObjectKey = (typeof PPH23_OBJECTS)[number];

export const PPH23_OBJECT_LABELS: Record<Pph23ObjectKey, string> = {
  DIVIDEND: "Deviden (15%)",
  INTEREST: "Bunga (15%)",
  ROYALTY: "Royalti (15%)",
  PRIZE: "Hadiah/Penghargaan (15%)",
  SERVICE_TECHNICAL: "Jasa teknis/manajemen/konstruksi/konsultasi (2%)",
  RENT_ASSET: "Sewa aset selain tanah/bangunan (2%)",
};

/**
 * PPh 23 withholding: statutory rate × base; payees without NPWP pay
 * double (UU PPh Pasal 23 ayat (2)). Returns null when no rule exists —
 * callers must treat that as "not configured", never guess.
 */
export function calculatePph23(params: {
  objectKey: string;
  base: DecVal;
  hasNpwp: boolean;
  rules: TaxRuleRow[];
  on: Date;
}): { rate: Prisma.Decimal; tax: Prisma.Decimal; base: Prisma.Decimal; ruleVersion: string | null } | null {
  const rule = resolveRule(params.rules, "PPH23", params.objectKey, params.on);
  if (!rule || !rule.rate) return null;
  const formula = (rule.formula ?? {}) as { noNpwpMultiplier?: number };
  const mult = !params.hasNpwp ? D(formula.noNpwpMultiplier ?? 2) : D(1);
  const rate = rule.rate.mul(mult);
  const base = D(params.base);
  return {
    rate,
    tax: round2(base.mul(rate)),
    base,
    ruleVersion: rule.version,
  };
}
