import type { AccountType } from "@/generated/prisma/enums";

/**
 * SAK EMKM financial-statement presentation lines. Each COA account may be
 * mapped to at most one line; a line groups any number of accounts. Balances
 * always come from the posted journal ledger — never from source documents.
 */

export type StatementSection =
  | "ASSET_CURRENT"
  | "ASSET_NONCURRENT"
  | "LIABILITY"
  | "EQUITY"
  | "REVENUE"
  | "EXPENSE";

export interface StatementLineDef {
  key: string;
  label: string;
  section: StatementSection;
  /** Account types allowed for this line. */
  allowedTypes: readonly AccountType[];
  /** How the line presents balances: debit-normal or credit-normal. */
  normal: "debit" | "credit";
}

const ASSET = ["ASSET"] as const;
const LIABILITY = ["LIABILITY"] as const;
const EQUITY = ["EQUITY"] as const;
const REVENUE = ["REVENUE"] as const;
const EXPENSE = ["EXPENSE"] as const;
const ASSET_ORcontra = ["ASSET"] as const;

export const STATEMENT_LINES: readonly StatementLineDef[] = [
  // Laporan Posisi Keuangan — Aset
  { key: "BS_CASH", label: "Kas dan setara kas", section: "ASSET_CURRENT", allowedTypes: ASSET, normal: "debit" },
  { key: "BS_RECEIVABLE", label: "Piutang usaha", section: "ASSET_CURRENT", allowedTypes: ASSET, normal: "debit" },
  { key: "BS_INVENTORY", label: "Persediaan", section: "ASSET_CURRENT", allowedTypes: ASSET, normal: "debit" },
  { key: "BS_CURRENT_ASSET_OTHER", label: "Aset lancar lainnya", section: "ASSET_CURRENT", allowedTypes: ASSET, normal: "debit" },
  { key: "BS_FIXED_ASSET", label: "Aset tetap", section: "ASSET_NONCURRENT", allowedTypes: ASSET, normal: "debit" },
  { key: "BS_ACCUM_DEPRECIATION", label: "Akumulasi penyusutan", section: "ASSET_NONCURRENT", allowedTypes: ASSET_ORcontra, normal: "credit" },
  { key: "BS_NONCURRENT_ASSET_OTHER", label: "Aset tidak lancar lainnya", section: "ASSET_NONCURRENT", allowedTypes: ASSET, normal: "debit" },
  // Laporan Posisi Keuangan — Liabilitas
  { key: "BS_TRADE_PAYABLE", label: "Utang usaha", section: "LIABILITY", allowedTypes: LIABILITY, normal: "credit" },
  { key: "BS_CURRENT_LIABILITY_OTHER", label: "Liabilitas jangka pendek lainnya", section: "LIABILITY", allowedTypes: LIABILITY, normal: "credit" },
  { key: "BS_NONCURRENT_LIABILITY", label: "Liabilitas jangka panjang", section: "LIABILITY", allowedTypes: LIABILITY, normal: "credit" },
  // Laporan Posisi Keuangan — Ekuitas
  { key: "BS_EQUITY_CAPITAL", label: "Modal", section: "EQUITY", allowedTypes: EQUITY, normal: "credit" },
  { key: "BS_EQUITY_RETAINED", label: "Saldo laba", section: "EQUITY", allowedTypes: EQUITY, normal: "credit" },
  { key: "BS_EQUITY_OTHER", label: "Ekuitas lainnya", section: "EQUITY", allowedTypes: EQUITY, normal: "credit" },
  // Laporan Laba Rugi — Pendapatan
  { key: "IS_REVENUE_OPERATING", label: "Pendapatan usaha", section: "REVENUE", allowedTypes: REVENUE, normal: "credit" },
  { key: "IS_REVENUE_OTHER", label: "Pendapatan lainnya", section: "REVENUE", allowedTypes: REVENUE, normal: "credit" },
  // Laporan Laba Rugi — Beban
  { key: "IS_COGS", label: "Beban pokok penjualan", section: "EXPENSE", allowedTypes: EXPENSE, normal: "debit" },
  { key: "IS_EXPENSE_SELLING", label: "Beban penjualan", section: "EXPENSE", allowedTypes: EXPENSE, normal: "debit" },
  { key: "IS_EXPENSE_ADMIN", label: "Beban umum dan administrasi", section: "EXPENSE", allowedTypes: EXPENSE, normal: "debit" },
  { key: "IS_EXPENSE_FINANCE", label: "Beban keuangan", section: "EXPENSE", allowedTypes: EXPENSE, normal: "debit" },
  { key: "IS_EXPENSE_TAX", label: "Beban pajak", section: "EXPENSE", allowedTypes: EXPENSE, normal: "debit" },
  { key: "IS_EXPENSE_OTHER", label: "Beban lainnya", section: "EXPENSE", allowedTypes: EXPENSE, normal: "debit" },
] as const;

export const STATEMENT_LINE_MAP = new Map(STATEMENT_LINES.map((l) => [l.key, l]));

export function statementLineDef(key: string): StatementLineDef | undefined {
  return STATEMENT_LINE_MAP.get(key);
}

/** Section display order for rendering. */
export const SECTION_ORDER: StatementSection[] = [
  "ASSET_CURRENT",
  "ASSET_NONCURRENT",
  "LIABILITY",
  "EQUITY",
  "REVENUE",
  "EXPENSE",
];

export const SECTION_LABELS: Record<StatementSection, string> = {
  ASSET_CURRENT: "Aset Lancar",
  ASSET_NONCURRENT: "Aset Tidak Lancar",
  LIABILITY: "Liabilitas",
  EQUITY: "Ekuitas",
  REVENUE: "Pendapatan",
  EXPENSE: "Beban",
};

/** Lines rendered inside each section, in order. */
export const SECTION_LINES: Record<StatementSection, string[]> = {
  ASSET_CURRENT: ["BS_CASH", "BS_RECEIVABLE", "BS_INVENTORY", "BS_CURRENT_ASSET_OTHER"],
  ASSET_NONCURRENT: ["BS_FIXED_ASSET", "BS_ACCUM_DEPRECIATION", "BS_NONCURRENT_ASSET_OTHER"],
  LIABILITY: ["BS_TRADE_PAYABLE", "BS_CURRENT_LIABILITY_OTHER", "BS_NONCURRENT_LIABILITY"],
  EQUITY: ["BS_EQUITY_CAPITAL", "BS_EQUITY_RETAINED", "BS_EQUITY_OTHER"],
  REVENUE: ["IS_REVENUE_OPERATING", "IS_REVENUE_OTHER"],
  EXPENSE: ["IS_COGS", "IS_EXPENSE_SELLING", "IS_EXPENSE_ADMIN", "IS_EXPENSE_FINANCE", "IS_EXPENSE_TAX", "IS_EXPENSE_OTHER"],
};

/** CALK sections — stable keys persisted in financial_statement_notes. */
export const CALK_SECTIONS = [
  { key: "entity", title: "1. Informasi Umum Entitas" },
  { key: "basis", title: "2. Dasar Penyusunan Laporan Keuangan" },
  { key: "policies", title: "3. Kebijakan Akuntansi yang Signifikan" },
  { key: "cash", title: "4. Kas dan Setara Kas" },
  { key: "receivables", title: "5. Piutang Usaha" },
  { key: "inventory", title: "6. Persediaan" },
  { key: "fixed_assets", title: "7. Aset Tetap" },
  { key: "payables", title: "8. Utang Usaha" },
  { key: "equity", title: "9. Modal dan Saldo Laba" },
  { key: "revenue", title: "10. Pendapatan" },
  { key: "expenses", title: "11. Beban" },
  { key: "other", title: "12. Informasi Tambahan Lainnya" },
] as const;

export type CalkSectionKey = (typeof CALK_SECTIONS)[number]["key"];
export const CALK_SECTION_KEYS = new Set<string>(CALK_SECTIONS.map((s) => s.key));

export function isValidStatementLine(key: string): boolean {
  return STATEMENT_LINE_MAP.has(key);
}

export function statementLinesForType(type: AccountType): StatementLineDef[] {
  return STATEMENT_LINES.filter((l) => l.allowedTypes.includes(type));
}
