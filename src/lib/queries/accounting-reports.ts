import { prisma } from "@/lib/prisma";
import {
  accountNormalBalance,
  addTotals,
  compareMovements,
  getJournalMovements,
  netBalance,
  zeroTotals,
  type AccountTotals,
} from "@/lib/accounting";
import { Prisma } from "@/generated/prisma/client";

export interface TrialBalanceParams {
  companyId: string;
  /** Period end (inclusive). Defaults to today. */
  to?: Date;
  /** Period start (inclusive). When omitted, opening = 0 and period covers everything ≤ to. */
  from?: Date;
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  endingDebit: number;
  endingCredit: number;
}

export interface TrialBalanceResult {
  rows: TrialBalanceRow[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
  totals: {
    openingDebit: number;
    openingCredit: number;
    periodDebit: number;
    periodCredit: number;
    endingDebit: number;
    endingCredit: number;
  };
  /** True when ending debits ≠ ending credits — ledger imbalance. */
  imbalanced: boolean;
}

function toBalanceColumns(t: AccountTotals) {
  const net = netBalance(t);
  return {
    debit: net.gt(0) ? net : new Prisma.Decimal(0),
    credit: net.lt(0) ? net.abs() : new Prisma.Decimal(0),
  };
}

export async function getTrialBalance({
  companyId,
  to,
  from,
  q,
  page = 1,
  pageSize = 100,
}: TrialBalanceParams): Promise<TrialBalanceResult> {
  const safePage = Math.max(1, Math.floor(page));
  const toDate = to ?? new Date();

  // Movements up to `to` split into opening (< from) and period ([from, to]).
  const allMovements = await getJournalMovements(prisma, companyId, {
    to: toDate,
  });

  const opening = new Map<string, AccountTotals>();
  const period = new Map<string, AccountTotals>();
  const get = (map: Map<string, AccountTotals>, id: string) => {
    let t = map.get(id);
    if (!t) {
      t = zeroTotals();
      map.set(id, t);
    }
    return t;
  };

  for (const m of allMovements) {
    const inPeriod = from ? m.entryDate >= from : true;
    const bucket = inPeriod ? period : opening;
    addTotals(get(bucket, m.accountId), m.debit, m.credit);
  }
  // Period columns are gross debit/credit movements; opening/ending are
  // net balances presented in debit/credit columns.

  // Accounts: any account with activity, plus optionally matching search.
  const accountIds = new Set<string>([
    ...opening.keys(),
    ...period.keys(),
  ]);
  const search = q?.trim().toLowerCase();
  const accounts = await prisma.account.findMany({
    where: {
      companyId,
      ...(accountIds.size > 0 ? { id: { in: [...accountIds] } } : { id: { in: [] } }),
    },
    orderBy: [{ code: "asc" }],
    select: { id: true, code: true, name: true, type: true, isActive: true },
  });

  let filtered = accounts;
  if (search) {
    filtered = accounts.filter(
      (a) =>
        a.code.toLowerCase().includes(search) ||
        a.name.toLowerCase().includes(search),
    );
  }

  const rows: TrialBalanceRow[] = filtered.map((a) => {
    const o = toBalanceColumns(opening.get(a.id) ?? zeroTotals());
    const p = period.get(a.id) ?? zeroTotals();
    // Ending net = opening net + period net (debit-positive signed).
    const oNet = netBalance(opening.get(a.id) ?? zeroTotals());
    const pNet = netBalance(p);
    const eNet = oNet.add(pNet);
    return {
      accountId: a.id,
      code: a.code,
      name: a.name,
      type: a.type,
      isActive: a.isActive,
      openingDebit: Number(o.debit),
      openingCredit: Number(o.credit),
      periodDebit: Number(p.debit),
      periodCredit: Number(p.credit),
      endingDebit: Number(eNet.gt(0) ? eNet : new Prisma.Decimal(0)),
      endingCredit: Number(eNet.lt(0) ? eNet.abs() : new Prisma.Decimal(0)),
    };
  });

  const total = rows.length;
  const paged = rows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const totals = rows.reduce(
    (acc, r) => ({
      openingDebit: acc.openingDebit + r.openingDebit,
      openingCredit: acc.openingCredit + r.openingCredit,
      periodDebit: acc.periodDebit + r.periodDebit,
      periodCredit: acc.periodCredit + r.periodCredit,
      endingDebit: acc.endingDebit + r.endingDebit,
      endingCredit: acc.endingCredit + r.endingCredit,
    }),
    {
      openingDebit: 0,
      openingCredit: 0,
      periodDebit: 0,
      periodCredit: 0,
      endingDebit: 0,
      endingCredit: 0,
    },
  );

  return {
    rows: paged,
    total,
    page: safePage,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    pageSize,
    totals,
    imbalanced: Math.abs(totals.endingDebit - totals.endingCredit) > 0.005,
  };
}

// ---------------------------------------------------------------------------
// General ledger
// ---------------------------------------------------------------------------

export interface GeneralLedgerParams {
  companyId: string;
  accountId: string;
  from?: Date;
  to?: Date;
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface GeneralLedgerResult {
  account: { id: string; code: string; name: string; type: string } | null;
  normalBalance: "debit" | "credit";
  openingBalance: number;
  closingBalance: number;
  rows: {
    lineId: string;
    journalEntryId: string;
    entryNumber: string;
    entryDate: string;
    description: string;
    sourceType: string;
    sourceId: string;
    debit: number;
    credit: number;
    runningBalance: number;
    createdByName: string | null;
  }[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
  /** True when `from` predates the first journal activity — ledger may be incomplete. */
  preLedgerWarning: boolean;
}

export async function getGeneralLedger({
  companyId,
  accountId,
  from,
  to,
  q,
  page = 1,
  pageSize = 50,
}: GeneralLedgerParams): Promise<GeneralLedgerResult> {
  const safePage = Math.max(1, Math.floor(page));
  const account = await prisma.account.findFirst({
    where: { id: accountId, companyId },
    select: { id: true, code: true, name: true, type: true },
  });
  if (!account) {
    return {
      account: null,
      normalBalance: "debit" as const,
      openingBalance: 0,
      closingBalance: 0,
      rows: [],
      total: 0,
      page: safePage,
      pageCount: 1,
      pageSize,
      preLedgerWarning: false,
    };
  }

  const normal = accountNormalBalance(account.type);
  // Running balances are expressed in the account's normal direction:
  // debit-normal accounts show debits−credits; credit-normal negate it.
  const sign = normal === "debit" ? new Prisma.Decimal(1) : new Prisma.Decimal(-1);
  const display = (net: Prisma.Decimal) => Number(net.mul(sign)) + 0;

  // Opening balance: all movements strictly before `from`.
  let openingNet = new Prisma.Decimal(0);
  if (from) {
    const before = await getJournalMovements(prisma, companyId, {
      accountId,
      to: new Date(from.getTime() - 1),
    });
    for (const m of before) openingNet = openingNet.add(m.debit).sub(m.credit);
  }

  // All movements in [from, to] (unbounded when omitted), chronologically.
  const movements = (
    await getJournalMovements(prisma, companyId, {
      accountId,
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    })
  ).sort(compareMovements);

  // Running balances are computed over the COMPLETE date-range ledger —
  // keyword search only decides which rows are displayed, never the math.
  // Each movement keeps its true running balance, including the effect of
  // non-matching transactions that occurred earlier in the period.
  let running = openingNet;
  const enriched = movements.map((m) => {
    running = running.add(m.debit).sub(m.credit);
    return { m, running };
  });

  const search = q?.trim().toLowerCase();
  const filtered = search
    ? enriched.filter(({ m }) =>
        m.entryNumber.toLowerCase().includes(search) ||
        m.description.toLowerCase().includes(search) ||
        m.sourceId.toLowerCase().includes(search),
      )
    : enriched;

  // Closing balance covers the full selected range, independent of `q`.
  const closingNet = enriched.length
    ? enriched[enriched.length - 1].running
    : openingNet;

  const total = filtered.length;
  const paged = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  // Pre-ledger warning: period starts before any journal activity exists.
  let preLedgerWarning = false;
  if (from) {
    const earliest = await prisma.journalEntry.findFirst({
      where: { companyId },
      orderBy: { entryDate: "asc" },
      select: { entryDate: true },
    });
    preLedgerWarning = !earliest || earliest.entryDate > from;
  }

  return {
    account,
    normalBalance: normal,
    openingBalance: display(openingNet),
    closingBalance: display(closingNet),
    rows: paged.map(({ m, running: run }) => ({
      lineId: m.lineId,
      journalEntryId: m.journalEntryId,
      entryNumber: m.entryNumber,
      entryDate: m.entryDate.toISOString().slice(0, 10),
      description: m.description,
      sourceType: m.sourceType,
      sourceId: m.sourceId,
      debit: Number(m.debit),
      credit: Number(m.credit),
      runningBalance: display(run),
      createdByName: m.createdByName,
    })),
    total,
    page: safePage,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    pageSize,
    preLedgerWarning,
  };
}
