import { prisma } from "@/lib/prisma";

export interface OpeningBalanceRow {
  id: string;
  balanceNumber: string;
  effectiveDate: string;
  memo: string | null;
  status: string;
  lineCount: number;
  totalDebit: number;
  totalCredit: number;
  createdByName: string;
  postedAt: string | null;
  createdAt: string;
}

export async function getOpeningBalanceList(companyId: string) {
  const rows = await prisma.openingBalance.findMany({
    where: { companyId },
    orderBy: [{ createdAt: "desc" }],
    include: {
      lines: { select: { debit: true, credit: true } },
      createdBy: { select: { fullName: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    balanceNumber: row.balanceNumber,
    effectiveDate: row.effectiveDate.toISOString().slice(0, 10),
    memo: row.memo,
    status: row.status,
    lineCount: row.lines.length,
    totalDebit: row.lines.reduce((s, l) => s + Number(l.debit), 0),
    totalCredit: row.lines.reduce((s, l) => s + Number(l.credit), 0),
    createdByName: row.createdBy.fullName,
    postedAt: row.postedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function getPostedOpeningBalance(companyId: string) {
  return prisma.openingBalance.findFirst({
    where: { companyId, status: "POSTED" },
    select: { id: true, balanceNumber: true, effectiveDate: true },
  });
}

export interface OpeningBalanceDetail {
  id: string;
  balanceNumber: string;
  effectiveDate: string;
  memo: string | null;
  status: string;
  voidReason: string | null;
  postedAt: string | null;
  voidedAt: string | null;
  createdAt: string;
  createdByName: string;
  postedByName: string | null;
  voidedByName: string | null;
  lines: {
    id: string;
    accountId: string;
    accountCode: string;
    accountName: string;
    accountType: string;
    debit: number;
    credit: number;
  }[];
  journal: {
    id: string;
    entryNumber: string;
    entryDate: string;
    reversedByEntryNumber: string | null;
  } | null;
}

export async function getOpeningBalanceDetail(
  companyId: string,
  id: string,
): Promise<OpeningBalanceDetail | null> {
  const balance = await prisma.openingBalance.findFirst({
    where: { id, companyId },
    include: {
      createdBy: { select: { fullName: true } },
      postedBy: { select: { fullName: true } },
      voidedBy: { select: { fullName: true } },
      lines: {
        orderBy: { account: { code: "asc" } },
        include: {
          account: { select: { code: true, name: true, type: true } },
        },
      },
    },
  });
  if (!balance) return null;

  const journal = await prisma.journalEntry.findFirst({
    where: { companyId, sourceType: "OPENING_BALANCE", sourceId: balance.id },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      entryNumber: true,
      entryDate: true,
      reversedBy: { select: { entryNumber: true }, take: 1 },
    },
  });

  return {
    id: balance.id,
    balanceNumber: balance.balanceNumber,
    effectiveDate: balance.effectiveDate.toISOString().slice(0, 10),
    memo: balance.memo,
    status: balance.status,
    voidReason: balance.voidReason,
    postedAt: balance.postedAt?.toISOString() ?? null,
    voidedAt: balance.voidedAt?.toISOString() ?? null,
    createdAt: balance.createdAt.toISOString(),
    createdByName: balance.createdBy.fullName,
    postedByName: balance.postedBy?.fullName ?? null,
    voidedByName: balance.voidedBy?.fullName ?? null,
    lines: balance.lines.map((line) => ({
      id: line.id,
      accountId: line.accountId,
      accountCode: line.account.code,
      accountName: line.account.name,
      accountType: line.account.type,
      debit: Number(line.debit),
      credit: Number(line.credit),
    })),
    journal: journal
      ? {
          id: journal.id,
          entryNumber: journal.entryNumber,
          entryDate: journal.entryDate.toISOString().slice(0, 10),
          reversedByEntryNumber: journal.reversedBy[0]?.entryNumber ?? null,
        }
      : null,
  };
}

export interface OpeningBalanceAccountOption {
  id: string;
  code: string;
  name: string;
  type: string;
}

export async function getOpeningBalanceAccountOptions(companyId: string) {
  return prisma.account.findMany({
    where: { companyId, isActive: true, isPostable: true },
    orderBy: [{ code: "asc" }],
    select: { id: true, code: true, name: true, type: true },
  });
}
