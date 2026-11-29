import { prisma } from "@/lib/prisma";
import { PAGE_SIZE } from "@/lib/constants";
import type { Prisma } from "@/generated/prisma/client";

export type ExpenseStatusFilter = "all" | "DRAFT" | "POSTED" | "VOIDED" | "CANCELLED";

export interface ExpenseListParams {
  companyId: string;
  q?: string;
  status?: ExpenseStatusFilter;
  accountId?: string;
  paymentMethod?: string;
  from?: Date;
  to?: Date;
  page?: number;
  pageSize?: number;
}

export interface ExpenseRow {
  id: string;
  expenseNumber: string;
  expenseDate: string;
  amount: number;
  description: string;
  reference: string | null;
  paymentMethod: string;
  status: string;
  accountId: string;
  accountName: string;
  accountCode: string;
  createdByName: string;
}

export interface ExpenseListResult {
  items: ExpenseRow[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
}

export async function getExpenseList({
  companyId,
  q,
  status = "all",
  accountId,
  paymentMethod,
  from,
  to,
  page = 1,
  pageSize = PAGE_SIZE,
}: ExpenseListParams): Promise<ExpenseListResult> {
  const safePage = Math.max(1, Math.floor(page));
  const search = q?.trim();

  const where: Prisma.ExpenseWhereInput = {
    companyId,
    ...(status !== "all" ? { status } : {}),
    ...(accountId ? { expenseAccountId: accountId } : {}),
    ...(paymentMethod ? { paymentMethod: paymentMethod as never } : {}),
    ...(from || to
      ? {
          expenseDate: {
            ...(from ? { gte: from } : {}),
            ...(to ? { lte: to } : {}),
          },
        }
      : {}),
    ...(search
      ? {
          OR: [
            { expenseNumber: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
            { reference: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.expense.count({ where }),
    prisma.expense.findMany({
      where,
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      skip: (safePage - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        expenseNumber: true,
        expenseDate: true,
        amount: true,
        description: true,
        reference: true,
        paymentMethod: true,
        status: true,
        expenseAccountId: true,
        expenseAccount: { select: { code: true, name: true } },
        createdBy: { select: { fullName: true } },
      },
    }),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      expenseNumber: row.expenseNumber,
      expenseDate: row.expenseDate.toISOString().slice(0, 10),
      amount: Number(row.amount),
      description: row.description,
      reference: row.reference,
      paymentMethod: row.paymentMethod,
      status: row.status,
      accountId: row.expenseAccountId,
      accountName: row.expenseAccount.name,
      accountCode: row.expenseAccount.code,
      createdByName: row.createdBy.fullName,
    })),
    total,
    page: safePage,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    pageSize,
  };
}

export interface ExpenseDetail {
  id: string;
  expenseNumber: string;
  expenseDate: string;
  amount: number;
  description: string;
  reference: string | null;
  memo: string | null;
  paymentMethod: string;
  status: string;
  voidReason: string | null;
  partnerId: string | null;
  partnerName: string | null;
  pph23ObjectKey: string | null;
  pph23Amount: number;
  postedAt: string | null;
  voidedAt: string | null;
  createdAt: string;
  account: { id: string; code: string; name: string };
  createdByName: string;
  postedByName: string | null;
  voidedByName: string | null;
  journal: {
    id: string;
    entryNumber: string;
    entryDate: string;
    reversedByEntryNumber: string | null;
  } | null;
}

export async function getExpenseDetail(
  companyId: string,
  expenseId: string,
): Promise<ExpenseDetail | null> {
  const expense = await prisma.expense.findFirst({
    where: { id: expenseId, companyId },
    include: {
      expenseAccount: { select: { id: true, code: true, name: true } },
      partner: { select: { id: true, name: true } },
      createdBy: { select: { fullName: true } },
      postedBy: { select: { fullName: true } },
      voidedBy: { select: { fullName: true } },
    },
  });
  if (!expense) return null;

  const journal = await prisma.journalEntry.findFirst({
    where: { companyId, sourceType: "EXPENSE", sourceId: expense.id },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      entryNumber: true,
      entryDate: true,
      reversedBy: { select: { entryNumber: true }, take: 1 },
    },
  });

  return {
    id: expense.id,
    expenseNumber: expense.expenseNumber,
    expenseDate: expense.expenseDate.toISOString().slice(0, 10),
    amount: Number(expense.amount),
    description: expense.description,
    reference: expense.reference,
    memo: expense.memo,
    paymentMethod: expense.paymentMethod,
    status: expense.status,
    voidReason: expense.voidReason,
    partnerId: expense.partnerId,
    partnerName: expense.partner?.name ?? null,
    pph23ObjectKey: expense.pph23ObjectKey,
    pph23Amount: Number(expense.pph23Amount ?? 0),
    postedAt: expense.postedAt?.toISOString() ?? null,
    voidedAt: expense.voidedAt?.toISOString() ?? null,
    createdAt: expense.createdAt.toISOString(),
    account: expense.expenseAccount,
    createdByName: expense.createdBy.fullName,
    postedByName: expense.postedBy?.fullName ?? null,
    voidedByName: expense.voidedBy?.fullName ?? null,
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

export interface ExpenseAccountOption {
  id: string;
  code: string;
  name: string;
}

export async function getExpenseAccountOptions(
  companyId: string,
): Promise<ExpenseAccountOption[]> {
  return prisma.account.findMany({
    where: {
      companyId,
      type: "EXPENSE",
      isActive: true,
      isPostable: true,
    },
    orderBy: [{ code: "asc" }],
    select: { id: true, code: true, name: true },
  });
}

export interface ExpenseStats {
  total: number;
  postedCount: number;
  postedAmount: number;
  draftCount: number;
}

export async function getExpenseStats(companyId: string): Promise<ExpenseStats> {
  const [total, posted, draft] = await Promise.all([
    prisma.expense.count({ where: { companyId } }),
    prisma.expense.aggregate({
      where: { companyId, status: "POSTED" },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.expense.count({ where: { companyId, status: "DRAFT" } }),
  ]);
  return {
    total,
    postedCount: posted._count._all,
    postedAmount: Number(posted._sum.amount ?? 0),
    draftCount: draft,
  };
}
