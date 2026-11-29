import { prisma } from "@/lib/prisma";
import { PAGE_SIZE } from "@/lib/constants";
import type { Prisma } from "@/generated/prisma/client";
import { getReceiptPayableInfo } from "@/lib/payables";

export type PaymentStatusFilter =
  | "all"
  | "DRAFT"
  | "POSTED"
  | "VOIDED"
  | "CANCELLED";

export interface SupplierPaymentListParams {
  companyId: string;
  q?: string;
  status?: PaymentStatusFilter;
  supplierId?: string;
  paymentMethod?: string;
  from?: Date;
  to?: Date;
  page?: number;
  pageSize?: number;
}

export interface SupplierPaymentRow {
  id: string;
  paymentNumber: string;
  paymentDate: string;
  amount: number;
  paymentMethod: string;
  reference: string | null;
  status: string;
  supplierId: string;
  supplierName: string;
  supplierCode: string | null;
  allocationCount: number;
  createdByName: string;
}

export interface SupplierPaymentListResult {
  items: SupplierPaymentRow[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
}

export async function getSupplierPaymentList({
  companyId,
  q,
  status = "all",
  supplierId,
  paymentMethod,
  from,
  to,
  page = 1,
  pageSize = PAGE_SIZE,
}: SupplierPaymentListParams): Promise<SupplierPaymentListResult> {
  const safePage = Math.max(1, Math.floor(page));
  const search = q?.trim();

  const where: Prisma.SupplierPaymentWhereInput = {
    companyId,
    ...(status !== "all" ? { status } : {}),
    ...(supplierId ? { supplierId } : {}),
    ...(paymentMethod ? { paymentMethod: paymentMethod as never } : {}),
    ...(from || to
      ? {
          paymentDate: {
            ...(from ? { gte: from } : {}),
            ...(to ? { lte: to } : {}),
          },
        }
      : {}),
    ...(search
      ? {
          OR: [
            { paymentNumber: { contains: search, mode: "insensitive" } },
            { reference: { contains: search, mode: "insensitive" } },
            { memo: { contains: search, mode: "insensitive" } },
            { supplier: { name: { contains: search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.supplierPayment.count({ where }),
    prisma.supplierPayment.findMany({
      where,
      orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
      skip: (safePage - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        paymentNumber: true,
        paymentDate: true,
        amount: true,
        paymentMethod: true,
        reference: true,
        status: true,
        supplierId: true,
        supplier: { select: { name: true, code: true } },
        _count: { select: { allocations: true } },
        createdBy: { select: { fullName: true } },
      },
    }),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      paymentNumber: row.paymentNumber,
      paymentDate: row.paymentDate.toISOString().slice(0, 10),
      amount: Number(row.amount),
      paymentMethod: row.paymentMethod,
      reference: row.reference,
      status: row.status,
      supplierId: row.supplierId,
      supplierName: row.supplier.name,
      supplierCode: row.supplier.code,
      allocationCount: row._count.allocations,
      createdByName: row.createdBy.fullName,
    })),
    total,
    page: safePage,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    pageSize,
  };
}

export interface AllocationDetail {
  id: string;
  receiptId: string;
  receiptNumber: string;
  purchaseNumber: string;
  amount: number;
}

export interface SupplierPaymentDetail {
  id: string;
  paymentNumber: string;
  paymentDate: string;
  amount: number;
  paymentMethod: string;
  reference: string | null;
  memo: string | null;
  status: string;
  voidReason: string | null;
  postedAt: string | null;
  voidedAt: string | null;
  createdAt: string;
  supplier: { id: string; name: string; code: string | null };
  createdByName: string;
  postedByName: string | null;
  voidedByName: string | null;
  pph23ObjectKey: string | null;
  pph23Amount: number;
  allocations: AllocationDetail[];
  journal: {
    id: string;
    entryNumber: string;
    entryDate: string;
    reversedByEntryNumber: string | null;
  } | null;
}

export async function getSupplierPaymentDetail(
  companyId: string,
  paymentId: string,
): Promise<SupplierPaymentDetail | null> {
  const payment = await prisma.supplierPayment.findFirst({
    where: { id: paymentId, companyId },
    include: {
      supplier: { select: { id: true, name: true, code: true } },
      createdBy: { select: { fullName: true } },
      postedBy: { select: { fullName: true } },
      voidedBy: { select: { fullName: true } },
      allocations: {
        orderBy: { createdAt: "asc" },
        include: {
          receipt: {
            select: {
              receiptNumber: true,
              purchase: { select: { purchaseNumber: true } },
            },
          },
        },
      },
    },
  });
  if (!payment) return null;

  const journal = await prisma.journalEntry.findFirst({
    where: { companyId, sourceType: "SUPPLIER_PAYMENT", sourceId: payment.id },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      entryNumber: true,
      entryDate: true,
      reversedBy: { select: { entryNumber: true }, take: 1 },
    },
  });

  return {
    id: payment.id,
    paymentNumber: payment.paymentNumber,
    paymentDate: payment.paymentDate.toISOString().slice(0, 10),
    amount: Number(payment.amount),
    paymentMethod: payment.paymentMethod,
    reference: payment.reference,
    memo: payment.memo,
    status: payment.status,
    voidReason: payment.voidReason,
    postedAt: payment.postedAt?.toISOString() ?? null,
    voidedAt: payment.voidedAt?.toISOString() ?? null,
    createdAt: payment.createdAt.toISOString(),
    supplier: payment.supplier,
    createdByName: payment.createdBy.fullName,
    postedByName: payment.postedBy?.fullName ?? null,
    voidedByName: payment.voidedBy?.fullName ?? null,
    pph23ObjectKey: payment.pph23ObjectKey,
    pph23Amount: Number(payment.pph23Amount ?? 0),
    allocations: payment.allocations.map((row) => ({
      id: row.id,
      receiptId: row.receiptId,
      receiptNumber: row.receipt.receiptNumber,
      purchaseNumber: row.receipt.purchase.purchaseNumber,
      amount: Number(row.amount),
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

export interface SupplierOption {
  id: string;
  name: string;
  code: string | null;
}

export async function getSupplierOptions(
  companyId: string,
): Promise<SupplierOption[]> {
  return prisma.businessPartner.findMany({
    where: {
      companyId,
      isActive: true,
      partnerType: { in: ["SUPPLIER", "BOTH"] },
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, code: true },
  });
}

export interface EligibleReceipt {
  receiptId: string;
  receiptNumber: string;
  purchaseNumber: string;
  receivedAt: string;
  payableAmount: number;
  paidAmount: number;
  outstanding: number;
  /** False when the receipt has no posted receipt journal — ineligible. */
  eligible: boolean;
  ineligibleReason: string | null;
}

/**
 * Receipts of one supplier with live payable positions. Receipts lacking a
 * PURCHASE_RECEIPT journal are returned flagged ineligible — historical
 * receipts predating automatic journaling are never silently settled.
 */
export async function getEligibleReceipts(
  companyId: string,
  supplierId: string,
): Promise<EligibleReceipt[]> {
  const receipts = await prisma.purchaseReceipt.findMany({
    where: {
      companyId,
      purchase: { supplierId },
    },
    orderBy: { receivedAt: "desc" },
    select: {
      id: true,
      receiptNumber: true,
      receivedAt: true,
      purchase: { select: { purchaseNumber: true } },
    },
  });
  if (receipts.length === 0) return [];

  const payables = await getReceiptPayableInfo(
    prisma,
    companyId,
    receipts.map((row) => row.id),
  );

  return receipts.map((receipt) => {
    const info = payables.get(receipt.id);
    const hasJournal = info?.hasJournal === true;
    const outstanding = Number(info?.outstanding ?? 0);
    const eligible = hasJournal && outstanding > 0;
    return {
      receiptId: receipt.id,
      receiptNumber: receipt.receiptNumber,
      purchaseNumber: receipt.purchase.purchaseNumber,
      receivedAt: receipt.receivedAt.toISOString(),
      payableAmount: Number(info?.payableAmount ?? 0),
      paidAmount: Number(info?.paidAmount ?? 0),
      outstanding,
      eligible,
      ineligibleReason: !hasJournal
        ? "Tidak ada jurnal penerimaan — tidak dapat diselesaikan otomatis."
        : outstanding <= 0
          ? "Sudah lunas."
          : null,
    };
  });
}

export interface SupplierPaymentStats {
  total: number;
  postedCount: number;
  postedAmount: number;
  draftCount: number;
  outstandingTotal: number;
}

export async function getSupplierPaymentStats(
  companyId: string,
): Promise<SupplierPaymentStats> {
  const [total, posted, draft, receipts] = await Promise.all([
    prisma.supplierPayment.count({ where: { companyId } }),
    prisma.supplierPayment.aggregate({
      where: { companyId, status: "POSTED" },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.supplierPayment.count({ where: { companyId, status: "DRAFT" } }),
    prisma.purchaseReceipt.findMany({
      where: { companyId },
      select: { id: true },
    }),
  ]);

  const payables = await getReceiptPayableInfo(
    prisma,
    companyId,
    receipts.map((row) => row.id),
  );
  let outstandingTotal = 0;
  for (const info of payables.values()) {
    outstandingTotal += Number(info.outstanding);
  }

  return {
    total,
    postedCount: posted._count._all,
    postedAmount: Number(posted._sum.amount ?? 0),
    draftCount: draft,
    outstandingTotal,
  };
}
