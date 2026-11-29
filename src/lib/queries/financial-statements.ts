import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import {
  getJournalMovements,
  accountNormalBalance,
} from "@/lib/accounting";
import {
  SECTION_LINES,
  SECTION_ORDER,
  statementLineDef,
  type StatementSection,
} from "@/lib/financial-statements";

type Db = Prisma.TransactionClient | typeof prisma;

const ZERO = new Prisma.Decimal(0);
const EPSILON = new Prisma.Decimal("0.005");

interface AccountNet {
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
}

/** Net (debit − credit) per account for all posted movements ≤ `to`. */
async function netByAccount(
  db: Db,
  companyId: string,
  opts: { from?: Date; to?: Date },
): Promise<Map<string, AccountNet>> {
  const movements = await getJournalMovements(db, companyId, opts);
  const map = new Map<string, AccountNet>();
  for (const m of movements) {
    let t = map.get(m.accountId);
    if (!t) {
      t = { debit: ZERO, credit: ZERO };
      map.set(m.accountId, t);
    }
    t.debit = t.debit.add(m.debit);
    t.credit = t.credit.add(m.credit);
  }
  return map;
}

/** Signed balance in the account's normal direction (positive = normal). */
function presented(net: AccountNet, type: string): Prisma.Decimal {
  const signed = net.debit.sub(net.credit);
  return accountNormalBalance(type as never) === "debit" ? signed : signed.neg();
}

interface MappingRow {
  accountId: string;
  statementLine: string;
}

async function getMappings(companyId: string): Promise<MappingRow[]> {
  return prisma.financialStatementAccountMapping.findMany({
    where: { companyId },
    select: { accountId: true, statementLine: true },
  });
}

async function getAccounts(companyId: string) {
  return prisma.account.findMany({
    where: { companyId },
    orderBy: [{ code: "asc" }],
    select: { id: true, code: true, name: true, type: true, isActive: true },
  });
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

export interface StatementAccountBalance {
  accountId: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
  balance: number;
}

export interface StatementLineGroup {
  key: string;
  label: string;
  normal: "debit" | "credit";
  accounts: StatementAccountBalance[];
  total: number;
}

export interface UnmappedAccount {
  accountId: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
  balance: number;
}

export interface MappingCompleteness {
  mappedAccounts: number;
  unmappedWithBalance: UnmappedAccount[];
  mappedInactive: { accountId: string; code: string; name: string; statementLine: string }[];
}

async function buildCompleteness(
  companyId: string,
  nets: Map<string, AccountNet>,
): Promise<MappingCompleteness> {
  const [mappings, accounts] = await Promise.all([
    getMappings(companyId),
    getAccounts(companyId),
  ]);
  const mappedIds = new Set(mappings.map((m) => m.accountId));
  const lineByAccount = new Map(mappings.map((m) => [m.accountId, m.statementLine]));

  const unmappedWithBalance: UnmappedAccount[] = [];
  const mappedInactive: MappingCompleteness["mappedInactive"] = [];

  for (const account of accounts) {
    const net = nets.get(account.id);
    const bal = net ? presented(net, account.type) : ZERO;
    const hasBalance = bal.abs().gt(EPSILON);
    if (!mappedIds.has(account.id)) {
      if (hasBalance && ["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"].includes(account.type)) {
        unmappedWithBalance.push({
          accountId: account.id,
          code: account.code,
          name: account.name,
          type: account.type,
          isActive: account.isActive,
          balance: Number(bal),
        });
      }
    } else if (!account.isActive) {
      mappedInactive.push({
        accountId: account.id,
        code: account.code,
        name: account.name,
        statementLine: lineByAccount.get(account.id)!,
      });
    }
  }

  return {
    mappedAccounts: mappings.length,
    unmappedWithBalance,
    mappedInactive,
  };
}

// ---------------------------------------------------------------------------
// Balance sheet
// ---------------------------------------------------------------------------

export interface BalanceSheetSection {
  key: StatementSection;
  label: string;
  groups: StatementLineGroup[];
  subtotal: number;
}

export interface BalanceSheetResult {
  asOf: string;
  priorAsOf: string | null;
  sections: BalanceSheetSection[];
  totalAssets: number;
  totalLiabilities: number;
  totalLiabilitiesCurrent: number;
  totalLiabilitiesNoncurrent: number;
  totalEquity: number;
  totalLiabilitiesAndEquity: number;
  /** Assets − (liabilities + equity); nonzero means the ledger doesn't articulate. */
  difference: number;
  imbalanced: boolean;
  /** Computed equity rows not backed by mapped accounts. */
  currentYearEarnings: number;
  priorYearsEarnings: number;
  fiscalYearStart: string;
  completeness: MappingCompleteness;
  /** True when the prior comparison date predates ledger coverage. */
  priorUnavailable: boolean;
  prior: {
    totalAssets: number;
    totalLiabilitiesAndEquity: number;
  } | null;
  earliestJournalDate: string | null;
}

function fiscalYearStartFor(asOf: Date, startMonth: number): Date {
  const y = asOf.getUTCFullYear();
  const m = asOf.getUTCMonth() + 1;
  const fyYear = m >= startMonth ? y : y - 1;
  return new Date(Date.UTC(fyYear, startMonth - 1, 1));
}

/** Net P&L (income-positive) across ALL revenue/expense accounts. */
async function netIncome(
  db: Db,
  companyId: string,
  opts: { from?: Date; to?: Date },
): Promise<Prisma.Decimal> {
  const nets = await netByAccount(db, companyId, opts);
  if (nets.size === 0) return ZERO;
  const accounts = await db.account.findMany({
    where: { companyId, id: { in: [...nets.keys()] }, type: { in: ["REVENUE", "EXPENSE"] } },
    select: { id: true, type: true },
  });
  let income = ZERO;
  for (const a of accounts) {
    const net = nets.get(a.id)!;
    const signed = net.debit.sub(net.credit); // debit-positive
    // Revenue credit balance → signed<0 → income>0; expense debit balance →
    // signed>0 → −signed<0 reduces income. Same formula for both types.
    income = income.add(signed.neg());
  }
  return income;
}

export async function getBalanceSheet(
  companyId: string,
  asOf: Date,
  company: { fiscalYearStartMonth: number },
): Promise<BalanceSheetResult> {
  const [mappings, accounts, nets] = await Promise.all([
    getMappings(companyId),
    getAccounts(companyId),
    netByAccount(prisma, companyId, { to: asOf }),
  ]);

  const lineByAccount = new Map(mappings.map((m) => [m.accountId, m.statementLine]));

  // Group mapped balances by statement line.
  const groups = new Map<string, StatementAccountBalance[]>();
  for (const account of accounts) {
    const line = lineByAccount.get(account.id);
    if (!line) continue;
    const net = nets.get(account.id);
    const bal = net ? presented(net, account.type) : ZERO;
    if (bal.abs().lte(EPSILON)) continue;
    const def = statementLineDef(line);
    if (!def) continue;
    const list = groups.get(line) ?? [];
    list.push({
      accountId: account.id,
      code: account.code,
      name: account.name,
      type: account.type,
      isActive: account.isActive,
      balance: Number(bal),
    });
    groups.set(line, list);
  }

  const buildGroup = (key: string): StatementLineGroup => {
    const def = statementLineDef(key)!;
    const rows = (groups.get(key) ?? []).sort((a, b) => a.code.localeCompare(b.code));
    const total = rows.reduce((s, r) => s + r.balance, 0);
    return { key, label: def.label, normal: def.normal, accounts: rows, total };
  };

  const sections: BalanceSheetSection[] = SECTION_ORDER
    .filter((s) => ["ASSET_CURRENT", "ASSET_NONCURRENT", "LIABILITY", "EQUITY"].includes(s))
    .map((section) => {
      const gs = SECTION_LINES[section].map(buildGroup);
      const subtotal = gs.reduce((s, g) => s + g.total, 0);
      return { key: section, label: SECTION_LABELS_INTERNAL[section], groups: gs, subtotal };
    });

  // Fiscal-year earnings split.
  const fyStart = fiscalYearStartFor(asOf, company.fiscalYearStartMonth);
  const [currentEarnings, priorEarnings] = await Promise.all([
    netIncome(prisma, companyId, { from: fyStart, to: asOf }),
    netIncome(prisma, companyId, { to: new Date(fyStart.getTime() - 1) }),
  ]);
  const currentYearEarnings = Number(currentEarnings);
  const priorYearsEarnings = Number(priorEarnings);

  const currentLiab = sections.find((s) => s.key === "LIABILITY")!;
  const currentAsset = sections.find((s) => s.key === "ASSET_CURRENT")!;
  const noncurrentAsset = sections.find((s) => s.key === "ASSET_NONCURRENT")!;
  const equity = sections.find((s) => s.key === "EQUITY")!;

  // Add computed earnings rows to the equity section.
  if (Math.abs(currentYearEarnings) > 0.004) {
    equity.groups.push({
      key: "__CURRENT_EARNINGS__",
      label: "Laba tahun berjalan",
      normal: "credit",
      accounts: [],
      total: currentYearEarnings,
    });
    equity.subtotal += currentYearEarnings;
  }
  if (Math.abs(priorYearsEarnings) > 0.004) {
    equity.groups.push({
      key: "__PRIOR_EARNINGS__",
      label: "Laba tahun-tahun sebelumnya",
      normal: "credit",
      accounts: [],
      total: priorYearsEarnings,
    });
    equity.subtotal += priorYearsEarnings;
  }

  const completeness = await buildCompleteness(companyId, nets);

  // Prior-period comparison: same date one year earlier.
  const priorDate = new Date(Date.UTC(
    asOf.getUTCFullYear() - 1,
    asOf.getUTCMonth(),
    asOf.getUTCDate(),
  ));
  const earliest = await prisma.journalEntry.findFirst({
    where: { companyId },
    orderBy: { entryDate: "asc" },
    select: { entryDate: true },
  });
  const priorUnavailable = !earliest || earliest.entryDate > priorDate;

  let prior: BalanceSheetResult["prior"] = null;
  if (!priorUnavailable) {
    // Same classification rules as the current column; P&L is represented by
    // the earnings plug so the comparison stays honest.
    const priorNets = await netByAccount(prisma, companyId, { to: priorDate });
    const priorAccounts = await prisma.account.findMany({
      where: { companyId },
      select: { id: true, type: true },
    });
    const typeById = new Map(priorAccounts.map((a) => [a.id, a.type]));
    const priorMappings = await getMappings(companyId);
    const priorLineByAccount = new Map(priorMappings.map((m) => [m.accountId, m.statementLine]));
    let pAssets = ZERO;
    let pLiabEquity = ZERO;
    for (const [accountId, net] of priorNets) {
      const type = typeById.get(accountId);
      const line = priorLineByAccount.get(accountId);
      if (!type || !line) continue;
      const def = statementLineDef(line);
      if (!def) continue;
      if (def.section === "REVENUE" || def.section === "EXPENSE") continue;
      const bal = presented(net, type); // normal-direction positive
      if (def.section === "ASSET_CURRENT" || def.section === "ASSET_NONCURRENT") {
        pAssets = pAssets.add(bal);
      } else {
        pLiabEquity = pLiabEquity.add(bal);
      }
    }
    const priorEarningsAll = await netIncome(prisma, companyId, { to: priorDate });
    pLiabEquity = pLiabEquity.add(priorEarningsAll); // income-positive → equity side
    prior = {
      totalAssets: Number(pAssets),
      totalLiabilitiesAndEquity: Number(pLiabEquity),
    };
  }

  const totalAssetsNum = currentAsset.subtotal + noncurrentAsset.subtotal;
  const totalLiabNum = currentLiab.subtotal;
  const totalEquityNum = equity.subtotal;
  const totalLENO = totalLiabNum + totalEquityNum;

  return {
    asOf: asOf.toISOString().slice(0, 10),
    priorAsOf: priorUnavailable ? null : priorDate.toISOString().slice(0, 10),
    sections,
    totalAssets: totalAssetsNum,
    totalLiabilities: totalLiabNum,
    totalLiabilitiesCurrent: currentLiab.groups
      .filter((g) => g.key !== "BS_NONCURRENT_LIABILITY")
      .reduce((s, g) => s + g.total, 0),
    totalLiabilitiesNoncurrent:
      currentLiab.groups.find((g) => g.key === "BS_NONCURRENT_LIABILITY")?.total ?? 0,
    totalEquity: totalEquityNum,
    totalLiabilitiesAndEquity: totalLENO,
    difference: totalAssetsNum - totalLENO,
    imbalanced: Math.abs(totalAssetsNum - totalLENO) > 0.005,
    currentYearEarnings,
    priorYearsEarnings,
    fiscalYearStart: fyStart.toISOString().slice(0, 10),
    completeness,
    priorUnavailable,
    prior,
    earliestJournalDate: earliest?.entryDate.toISOString().slice(0, 10) ?? null,
  };
}

const SECTION_LABELS_INTERNAL: Record<StatementSection, string> = {
  ASSET_CURRENT: "Aset Lancar",
  ASSET_NONCURRENT: "Aset Tidak Lancar",
  LIABILITY: "Liabilitas",
  EQUITY: "Ekuitas",
  REVENUE: "Pendapatan",
  EXPENSE: "Beban",
};

// ---------------------------------------------------------------------------
// Income statement
// ---------------------------------------------------------------------------

export type IncomeStatementLineGroup = StatementLineGroup;

export interface IncomeStatementResult {
  from: string;
  to: string;
  sections: {
    key: "REVENUE" | "EXPENSE";
    label: string;
    groups: IncomeStatementLineGroup[];
    subtotal: number;
  }[];
  totalRevenue: number;
  totalExpense: number;
  netIncome: number;
  completeness: MappingCompleteness;
  unmappedPL: UnmappedAccount[];
  hasActivity: boolean;
  earliestJournalDate: string | null;
}

export async function getIncomeStatement(
  companyId: string,
  from: Date,
  to: Date,
): Promise<IncomeStatementResult> {
  const [mappings, accounts, nets] = await Promise.all([
    getMappings(companyId),
    getAccounts(companyId),
    netByAccount(prisma, companyId, { from, to }),
  ]);

  const lineByAccount = new Map(mappings.map((m) => [m.accountId, m.statementLine]));

  const groups = new Map<string, StatementAccountBalance[]>();
  for (const account of accounts) {
    if (account.type !== "REVENUE" && account.type !== "EXPENSE") continue;
    const net = nets.get(account.id);
    if (!net) continue;
    const signed = net.debit.sub(net.credit);
    const bal = account.type === "REVENUE" ? signed.neg() : signed; // income/expense positive
    if (bal.abs().lte(EPSILON)) continue;

    const line = lineByAccount.get(account.id);
    const def = line ? statementLineDef(line) : undefined;
    const target = def && (def.section === "REVENUE" || def.section === "EXPENSE")
      ? def.key
      : "__UNMAPPED__";
    const list = groups.get(target) ?? [];
    list.push({
      accountId: account.id,
      code: account.code,
      name: account.name,
      type: account.type,
      isActive: account.isActive,
      balance: Number(bal),
    });
    groups.set(target, list);
  }

  const buildGroup = (key: string, label: string, normal: "debit" | "credit"): IncomeStatementLineGroup => {
    const rows = (groups.get(key) ?? []).sort((a, b) => a.code.localeCompare(b.code));
    const total = rows.reduce((s, r) => s + r.balance, 0);
    return { key, label, normal, accounts: rows, total };
  };

  const revenueGroups = SECTION_LINES.REVENUE.map((k) =>
    buildGroup(k, statementLineDef(k)!.label, "credit"),
  );
  const expenseGroups = SECTION_LINES.EXPENSE.map((k) =>
    buildGroup(k, statementLineDef(k)!.label, "debit"),
  );
  const unmappedRows = groups.get("__UNMAPPED__") ?? [];

  const totalRevenue = revenueGroups.reduce((s, g) => s + g.total, 0);
  const totalExpense = expenseGroups.reduce((s, g) => s + g.total, 0);
  const netIncome = totalRevenue - totalExpense;

  const completeness = await buildCompleteness(companyId, nets);

  const earliest = await prisma.journalEntry.findFirst({
    where: { companyId },
    orderBy: { entryDate: "asc" },
    select: { entryDate: true },
  });

  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
    sections: [
      { key: "REVENUE", label: "Pendapatan", groups: revenueGroups, subtotal: totalRevenue },
      { key: "EXPENSE", label: "Beban", groups: expenseGroups, subtotal: totalExpense },
    ],
    totalRevenue,
    totalExpense,
    netIncome,
    completeness,
    unmappedPL: unmappedRows.map((r) => ({
      accountId: r.accountId,
      code: r.code,
      name: r.name,
      type: r.type,
      isActive: r.isActive,
      balance: r.balance,
    })),
    hasActivity: nets.size > 0,
    earliestJournalDate: earliest?.entryDate.toISOString().slice(0, 10) ?? null,
  };
}

// ---------------------------------------------------------------------------
// CALK disclosures
// ---------------------------------------------------------------------------

export interface CalkDisclosure {
  sectionKey: string;
  balances: { label: string; code: string; name: string; balance: number }[];
  total: number;
  unavailable: string | null;
}

/** Ledger-derived balances for CALK sections at the report date. */
export async function getCalkDisclosures(
  companyId: string,
  asOf: Date,
): Promise<Record<string, CalkDisclosure>> {
  const [mappings, accounts, nets] = await Promise.all([
    getMappings(companyId),
    getAccounts(companyId),
    netByAccount(prisma, companyId, { to: asOf }),
  ]);
  const lineByAccount = new Map(mappings.map((m) => [m.accountId, m.statementLine]));

  const lineTotals = new Map<string, number>();
  const lineAccounts = new Map<string, CalkDisclosure["balances"]>();
  for (const account of accounts) {
    const line = lineByAccount.get(account.id);
    if (!line) continue;
    const net = nets.get(account.id);
    const bal = net ? Number(presented(net, account.type)) : 0;
    if (Math.abs(bal) <= 0.004) continue;
    lineTotals.set(line, (lineTotals.get(line) ?? 0) + bal);
    const list = lineAccounts.get(line) ?? [];
    list.push({
      label: statementLineDef(line)?.label ?? line,
      code: account.code,
      name: account.name,
      balance: bal,
    });
    lineAccounts.set(line, list);
  }

  const pick = (keys: string[]): CalkDisclosure["balances"] =>
    keys.flatMap((k) => lineAccounts.get(k) ?? []);

  const sum = (keys: string[]) =>
    keys.reduce((s, k) => s + (lineTotals.get(k) ?? 0), 0);

  const disc = (
    sectionKey: string,
    keys: string[],
    unavailable?: string,
  ): CalkDisclosure => ({
    sectionKey,
    balances: pick(keys),
    total: sum(keys),
    unavailable:
      unavailable ??
      (keys.every((k) => !lineTotals.has(k))
        ? "Belum ada akun yang dipetakan ke kategori ini."
        : null),
  });

  return {
    entity: { sectionKey: "entity", balances: [], total: 0, unavailable: null },
    basis: { sectionKey: "basis", balances: [], total: 0, unavailable: null },
    policies: { sectionKey: "policies", balances: [], total: 0, unavailable: null },
    cash: disc("cash", ["BS_CASH"]),
    receivables: disc("receivables", ["BS_RECEIVABLE"]),
    inventory: disc("inventory", ["BS_INVENTORY"]),
    fixed_assets: disc("fixed_assets", ["BS_FIXED_ASSET", "BS_ACCUM_DEPRECIATION"]),
    payables: disc("payables", ["BS_TRADE_PAYABLE", "BS_CURRENT_LIABILITY_OTHER"]),
    equity: disc("equity", ["BS_EQUITY_CAPITAL", "BS_EQUITY_RETAINED", "BS_EQUITY_OTHER"]),
    revenue: disc("revenue", ["IS_REVENUE_OPERATING", "IS_REVENUE_OTHER"]),
    expenses: disc("expenses", [
      "IS_COGS",
      "IS_EXPENSE_SELLING",
      "IS_EXPENSE_ADMIN",
      "IS_EXPENSE_FINANCE",
      "IS_EXPENSE_TAX",
      "IS_EXPENSE_OTHER",
    ]),
    other: { sectionKey: "other", balances: [], total: 0, unavailable: null },
  };
}

export async function getFinancialNotes(companyId: string) {
  return prisma.financialStatementNote.findMany({
    where: { companyId },
    select: {
      sectionKey: true,
      title: true,
      content: true,
      updatedAt: true,
      updatedBy: { select: { fullName: true } },
    },
  });
}

export async function getStatementMappings(companyId: string) {
  return prisma.financialStatementAccountMapping.findMany({
    where: { companyId },
    select: { accountId: true, statementLine: true },
  });
}
