import { Prisma } from "@/generated/prisma/client";
import type { PrismaClient } from "@/generated/prisma/client";
import type { AccountType } from "@/generated/prisma/enums";

type Db = Prisma.TransactionClient | PrismaClient;

/**
 * Shared accounting calculations. Every report derives balances exclusively
 * from POSTED journal entries — never from source documents directly.
 * Reversal journals are ordinary POSTED entries with swapped debit/credit, so
 * they net correctly without special handling.
 */

export const DEBIT_NORMAL_TYPES: ReadonlySet<AccountType> = new Set([
  "ASSET",
  "EXPENSE",
]);

export function accountNormalBalance(type: AccountType): "debit" | "credit" {
  return DEBIT_NORMAL_TYPES.has(type) ? "debit" : "credit";
}

export interface JournalLineMovement {
  lineId: string;
  journalEntryId: string;
  accountId: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  entryNumber: string;
  entryDate: Date;
  sourceType: string;
  sourceId: string;
  description: string;
  createdByName: string | null;
  createdAt: Date;
}

interface LineRow {
  id: string;
  journalEntryId: string;
  accountId: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  journalEntry: {
    entryNumber: string;
    entryDate: Date;
    sourceType: string;
    sourceId: string;
    description: string;
    createdAt: Date;
    createdBy: { fullName: string } | null;
  };
}

/**
 * Fetches journal lines for a company, optionally scoped to one account and
 * an entry-date range [from, to] (both inclusive, either may be omitted).
 * Only entries dated within the range are returned; journal status is always
 * POSTED in this schema so no extra filter is needed.
 */
export async function getJournalMovements(
  db: Db,
  companyId: string,
  options?: { accountId?: string; from?: Date; to?: Date },
): Promise<JournalLineMovement[]> {
  const entryDate: Record<string, Date> = {};
  if (options?.from) entryDate.gte = options.from;
  if (options?.to) entryDate.lte = options.to;

  const rows = (await db.journalEntryLine.findMany({
    where: {
      companyId,
      ...(options?.accountId ? { accountId: options.accountId } : {}),
      journalEntry: {
        companyId,
        ...(Object.keys(entryDate).length > 0 ? { entryDate } : {}),
      },
    },
    select: {
      id: true,
      journalEntryId: true,
      accountId: true,
      debit: true,
      credit: true,
      journalEntry: {
        select: {
          entryNumber: true,
          entryDate: true,
          sourceType: true,
          sourceId: true,
          description: true,
          createdAt: true,
          createdBy: { select: { fullName: true } },
        },
      },
    },
  })) as unknown as LineRow[];

  return rows.map((row) => ({
    lineId: row.id,
    journalEntryId: row.journalEntryId,
    accountId: row.accountId,
    debit: row.debit,
    credit: row.credit,
    entryNumber: row.journalEntry.entryNumber,
    entryDate: row.journalEntry.entryDate,
    sourceType: row.journalEntry.sourceType,
    sourceId: row.journalEntry.sourceId,
    description: row.journalEntry.description,
    createdByName: row.journalEntry.createdBy?.fullName ?? null,
    createdAt: row.journalEntry.createdAt,
  }));
}

/** Deterministic chronological order for ledger presentation. */
export function compareMovements(a: JournalLineMovement, b: JournalLineMovement): number {
  const byDate = a.entryDate.getTime() - b.entryDate.getTime();
  if (byDate !== 0) return byDate;
  const byCreated = a.createdAt.getTime() - b.createdAt.getTime();
  if (byCreated !== 0) return byCreated;
  const byEntry = a.journalEntryId.localeCompare(b.journalEntryId);
  if (byEntry !== 0) return byEntry;
  return a.lineId.localeCompare(b.lineId);
}

export interface AccountTotals {
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
}

export function zeroTotals(): AccountTotals {
  return { debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(0) };
}

export function addTotals(into: AccountTotals, debit: Prisma.Decimal, credit: Prisma.Decimal): void {
  into.debit = into.debit.add(debit);
  into.credit = into.credit.add(credit);
}

/** Signed net = debits − credits (positive = debit balance). */
export function netBalance(t: AccountTotals): Prisma.Decimal {
  return t.debit.sub(t.credit);
}
