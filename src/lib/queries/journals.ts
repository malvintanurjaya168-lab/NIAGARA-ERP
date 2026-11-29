import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { PAGE_SIZE } from "@/lib/constants";
import type { JournalSourceType } from "@/generated/prisma/enums";
import {
  JOURNAL_ACCOUNT_PURPOSES,
  PURPOSE_ACCOUNT_TYPE,
  PURPOSE_LABELS,
} from "@/lib/journal";
import { JOURNAL_SOURCE_LABELS } from "@/lib/constants";

export { JOURNAL_SOURCE_LABELS };

export interface JournalListParams {
  companyId: string;
  sourceType?: string;
  q?: string;
  from?: Date;
  to?: Date;
  page?: number;
  pageSize?: number;
}

export interface JournalRow {
  id: string;
  entryNumber: string;
  entryDate: string;
  sourceType: JournalSourceType;
  sourceId: string;
  description: string;
  status: string;
  reversesEntryId: string | null;
  totalDebit: number;
  lineCount: number;
  createdByName: string;
}

export interface JournalListResult {
  items: JournalRow[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
}

export async function getJournalList({
  companyId,
  sourceType,
  q,
  from,
  to,
  page = 1,
  pageSize = PAGE_SIZE,
}: JournalListParams): Promise<JournalListResult> {
  const safePage = Math.max(1, Math.floor(page));
  const search = q?.trim();

  const where: Prisma.JournalEntryWhereInput = {
    companyId,
    ...(sourceType && sourceType in JOURNAL_SOURCE_LABELS
      ? { sourceType: sourceType as JournalSourceType }
      : {}),
    ...(search
      ? {
          OR: [
            { entryNumber: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
    ...(from || to
      ? {
          entryDate: {
            ...(from ? { gte: from } : {}),
            ...(to ? { lt: to } : {}),
          },
        }
      : {}),
  };

  const [total, entries] = await Promise.all([
    prisma.journalEntry.count({ where }),
    prisma.journalEntry.findMany({
      where,
      orderBy: [{ entryDate: "desc" }, { entryNumber: "desc" }],
      skip: (safePage - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        entryNumber: true,
        entryDate: true,
        sourceType: true,
        sourceId: true,
        description: true,
        status: true,
        reversesEntryId: true,
        createdBy: { select: { fullName: true } },
        lines: { select: { debit: true } },
      },
    }),
  ]);

  return {
    items: entries.map((entry) => ({
      id: entry.id,
      entryNumber: entry.entryNumber,
      entryDate: entry.entryDate.toISOString(),
      sourceType: entry.sourceType,
      sourceId: entry.sourceId,
      description: entry.description,
      status: entry.status,
      reversesEntryId: entry.reversesEntryId,
      totalDebit: entry.lines.reduce(
        (sum, line) => sum + Number(line.debit),
        0,
      ),
      lineCount: entry.lines.length,
      createdByName: entry.createdBy.fullName,
    })),
    total,
    page: safePage,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    pageSize,
  };
}

export interface JournalLineRow {
  id: string;
  accountCode: string;
  accountName: string;
  accountType: string;
  debit: number;
  credit: number;
  memo: string | null;
}

export interface JournalDetail {
  id: string;
  entryNumber: string;
  entryDate: string;
  sourceType: JournalSourceType;
  sourceId: string;
  description: string;
  memo: string | null;
  status: string;
  reversesEntryId: string | null;
  reversedByEntryId: string | null;
  createdByName: string;
  createdAt: string;
  lines: JournalLineRow[];
  totalDebit: number;
  totalCredit: number;
}

export async function getJournalDetail(
  companyId: string,
  id: string,
): Promise<JournalDetail | null> {
  const entry = await prisma.journalEntry.findFirst({
    where: { id, companyId },
    select: {
      id: true,
      entryNumber: true,
      entryDate: true,
      sourceType: true,
      sourceId: true,
      description: true,
      memo: true,
      status: true,
      reversesEntryId: true,
      createdAt: true,
      createdBy: { select: { fullName: true } },
      reversedBy: {
        select: { id: true },
        take: 1,
      },
      lines: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          debit: true,
          credit: true,
          memo: true,
          account: {
            select: { code: true, name: true, type: true },
          },
        },
      },
    },
  });
  if (!entry) return null;

  const lines = entry.lines.map((line) => ({
    id: line.id,
    accountCode: line.account.code,
    accountName: line.account.name,
    accountType: line.account.type,
    debit: Number(line.debit),
    credit: Number(line.credit),
    memo: line.memo,
  }));

  return {
    id: entry.id,
    entryNumber: entry.entryNumber,
    entryDate: entry.entryDate.toISOString(),
    sourceType: entry.sourceType,
    sourceId: entry.sourceId,
    description: entry.description,
    memo: entry.memo,
    status: entry.status,
    reversesEntryId: entry.reversesEntryId,
    reversedByEntryId: entry.reversedBy[0]?.id ?? null,
    createdByName: entry.createdBy.fullName,
    createdAt: entry.createdAt.toISOString(),
    lines,
    totalDebit: lines.reduce((sum, line) => sum + line.debit, 0),
    totalCredit: lines.reduce((sum, line) => sum + line.credit, 0),
  };
}

export interface PostableAccountOption {
  id: string;
  code: string;
  name: string;
  type: string;
}

export async function getPostableAccountOptions(
  companyId: string,
): Promise<PostableAccountOption[]> {
  const accounts = await prisma.account.findMany({
    where: { companyId, isActive: true, isPostable: true },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true, type: true },
  });
  return accounts.map((account) => ({
    id: account.id,
    code: account.code,
    name: account.name,
    type: account.type,
  }));
}

export interface AccountMappingRow {
  purpose: string;
  purposeLabel: string;
  accountId: string | null;
  accountCode: string | null;
  accountName: string | null;
  expectedType: string;
}

export async function getAccountMappingRows(
  companyId: string,
): Promise<AccountMappingRow[]> {
  const mappings = await prisma.accountMapping.findMany({
    where: { companyId },
    include: {
      account: { select: { code: true, name: true } },
    },
  });

  const byPurpose = new Map(
    mappings.map((mapping) => [mapping.purpose, mapping]),
  );

  return JOURNAL_ACCOUNT_PURPOSES.map((purpose) => {
    const mapping = byPurpose.get(purpose);
    return {
      purpose,
      purposeLabel: PURPOSE_LABELS[purpose],
      accountId: mapping?.accountId ?? null,
      accountCode: mapping?.account.code ?? null,
      accountName: mapping?.account.name ?? null,
      expectedType: PURPOSE_ACCOUNT_TYPE[purpose],
    };
  });
}
