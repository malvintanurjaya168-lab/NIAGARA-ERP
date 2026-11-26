import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { PAGE_SIZE } from "@/lib/constants";

export type PurchaseStatusFilter =
  | "all"
  | "DRAFT"
  | "ORDERED"
  | "PARTIALLY_RECEIVED"
  | "RECEIVED"
  | "CANCELLED";

export interface PurchaseListParams {
  companyId: string;
  status?: PurchaseStatusFilter;
  q?: string;
  supplierId?: string;
  from?: Date;
  to?: Date;
  page?: number;
  pageSize?: number;
}

export interface PurchaseRow {
  id: string;
  purchaseNumber: string;
  status: string;
  note: string | null;
  totalAmount: number;
  createdAt: string;
  orderedAt: string | null;
  receivedAt: string | null;
  supplier: { id: string; name: string; code: string | null };
  warehouse: { code: string; name: string };
  itemCount: number;
  receiptCount: number;
}

export interface PurchaseListResult {
  items: PurchaseRow[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
}

export async function getPurchaseList({
  companyId,
  status = "all",
  q,
  supplierId,
  from,
  to,
  page = 1,
  pageSize = PAGE_SIZE,
}: PurchaseListParams): Promise<PurchaseListResult> {
  const search = q?.trim();
  const safePage = Math.max(1, Math.floor(page));

  const where: Prisma.PurchaseWhereInput = {
    companyId,
    ...(status !== "all"
      ? { status: status as Prisma.PurchaseWhereInput["status"] }
      : {}),
    ...(supplierId ? { supplierId } : {}),
    ...(from || to
      ? {
          createdAt: {
            ...(from ? { gte: from } : {}),
            ...(to ? { lt: to } : {}),
          },
        }
      : {}),
    ...(search
      ? {
          OR: [
            {
              purchaseNumber: {
                contains: search,
                mode: "insensitive",
              },
            },
            {
              supplier: {
                name: { contains: search, mode: "insensitive" },
              },
            },
          ],
        }
      : {}),
  };

  const [total, purchases] = await Promise.all([
    prisma.purchase.count({ where }),
    prisma.purchase.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        purchaseNumber: true,
        status: true,
        note: true,
        totalAmount: true,
        createdAt: true,
        orderedAt: true,
        receivedAt: true,
        supplier: { select: { id: true, name: true, code: true } },
        warehouse: { select: { code: true, name: true } },
        _count: { select: { items: true, receipts: true } },
      },
    }),
  ]);

  return {
    items: purchases.map((purchase) => ({
      id: purchase.id,
      purchaseNumber: purchase.purchaseNumber,
      status: purchase.status,
      note: purchase.note,
      totalAmount: Number(purchase.totalAmount),
      createdAt: purchase.createdAt.toISOString(),
      orderedAt: purchase.orderedAt?.toISOString() ?? null,
      receivedAt: purchase.receivedAt?.toISOString() ?? null,
      supplier: purchase.supplier,
      warehouse: purchase.warehouse,
      itemCount: purchase._count.items,
      receiptCount: purchase._count.receipts,
    })),
    total,
    page: safePage,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    pageSize,
  };
}

export interface PurchaseStats {
  total: number;
  draft: number;
  ordered: number;
  partiallyReceived: number;
  received: number;
  cancelled: number;
}

export async function getPurchaseStats(
  companyId: string,
): Promise<PurchaseStats> {
  const [total, draft, ordered, partiallyReceived, received, cancelled] =
    await Promise.all([
      prisma.purchase.count({ where: { companyId } }),
      prisma.purchase.count({ where: { companyId, status: "DRAFT" } }),
      prisma.purchase.count({ where: { companyId, status: "ORDERED" } }),
      prisma.purchase.count({
        where: { companyId, status: "PARTIALLY_RECEIVED" },
      }),
      prisma.purchase.count({ where: { companyId, status: "RECEIVED" } }),
      prisma.purchase.count({ where: { companyId, status: "CANCELLED" } }),
    ]);
  return { total, draft, ordered, partiallyReceived, received, cancelled };
}

export interface PurchaseItemDetail {
  id: string;
  productId: string;
  name: string;
  sku: string;
  baseUnit: string;
  enteredQuantity: number;
  unitSnapshot: string;
  conversionFactorSnapshot: number;
  baseQuantity: number;
  purchasePrice: number;
  baseUnitPrice: number;
  lineTotal: number;
  receivedBaseQuantity: number;
  remainingBaseQuantity: number;
}

export interface PurchaseReceiptRow {
  id: string;
  receiptNumber: string;
  receivedAt: string;
  receivedByName: string;
  note: string | null;
  items: {
    purchaseItemId: string;
    enteredQuantity: number;
    unitSnapshot: string;
    baseQuantity: number;
  }[];
}

export interface PurchaseDetail {
  id: string;
  purchaseNumber: string;
  status: string;
  note: string | null;
  totalAmount: number;
  createdAt: string;
  orderedAt: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
  expectedAt: string | null;
  supplier: { id: string; name: string; code: string | null; phone: string | null; address: string | null };
  warehouse: { id: string; code: string; name: string };
  createdByName: string;
  items: PurchaseItemDetail[];
  receipts: PurchaseReceiptRow[];
}

export async function getPurchaseDetail(
  companyId: string,
  purchaseId: string,
): Promise<PurchaseDetail | null> {
  const purchase = await prisma.purchase.findFirst({
    where: { id: purchaseId, companyId },
    select: {
      id: true,
      purchaseNumber: true,
      status: true,
      note: true,
      totalAmount: true,
      createdAt: true,
      orderedAt: true,
      receivedAt: true,
      cancelledAt: true,
      expectedAt: true,
      supplier: {
        select: { id: true, name: true, code: true, phone: true, address: true },
      },
      warehouse: { select: { id: true, code: true, name: true } },
      createdBy: { select: { fullName: true } },
      items: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          productId: true,
          enteredQuantity: true,
          unitSnapshot: true,
          conversionFactorSnapshot: true,
          baseQuantity: true,
          purchasePrice: true,
          baseUnitPrice: true,
          lineTotal: true,
          receivedBaseQuantity: true,
          product: { select: { name: true, sku: true, unit: true } },
        },
      },
      receipts: {
        orderBy: { receivedAt: "desc" },
        select: {
          id: true,
          receiptNumber: true,
          receivedAt: true,
          note: true,
          receivedBy: { select: { fullName: true } },
          items: {
            select: {
              purchaseItemId: true,
              enteredQuantity: true,
              unitSnapshot: true,
              baseQuantity: true,
            },
          },
        },
      },
    },
  });

  if (!purchase) return null;

  return {
    id: purchase.id,
    purchaseNumber: purchase.purchaseNumber,
    status: purchase.status,
    note: purchase.note,
    totalAmount: Number(purchase.totalAmount),
    createdAt: purchase.createdAt.toISOString(),
    orderedAt: purchase.orderedAt?.toISOString() ?? null,
    receivedAt: purchase.receivedAt?.toISOString() ?? null,
    cancelledAt: purchase.cancelledAt?.toISOString() ?? null,
    expectedAt: purchase.expectedAt?.toISOString() ?? null,
    supplier: purchase.supplier,
    warehouse: purchase.warehouse,
    createdByName: purchase.createdBy.fullName,
    items: purchase.items.map((item) => {
      const baseQuantity = Number(item.baseQuantity);
      const received = Number(item.receivedBaseQuantity);
      return {
        id: item.id,
        productId: item.productId,
        name: item.product.name,
        sku: item.product.sku,
        baseUnit: item.product.unit,
        enteredQuantity: Number(item.enteredQuantity),
        unitSnapshot: item.unitSnapshot,
        conversionFactorSnapshot: Number(item.conversionFactorSnapshot),
        baseQuantity,
        purchasePrice: Number(item.purchasePrice),
        baseUnitPrice: Number(item.baseUnitPrice),
        lineTotal: Number(item.lineTotal),
        receivedBaseQuantity: received,
        remainingBaseQuantity: baseQuantity - received,
      };
    }),
    receipts: purchase.receipts.map((receipt) => ({
      id: receipt.id,
      receiptNumber: receipt.receiptNumber,
      receivedAt: receipt.receivedAt.toISOString(),
      receivedByName: receipt.receivedBy.fullName,
      note: receipt.note,
      items: receipt.items.map((item) => ({
        purchaseItemId: item.purchaseItemId,
        enteredQuantity: Number(item.enteredQuantity),
        unitSnapshot: item.unitSnapshot,
        baseQuantity: Number(item.baseQuantity),
      })),
    })),
  };
}

export interface PurchaseSupplierOption {
  id: string;
  name: string;
  code: string | null;
}

/**
 * Supplier picker for purchase screens. Guarded by purchases.manage at the
 * page/action layer — intentionally narrower than the full partner directory
 * so roles without partners.view (e.g. INVENTORY_STAFF) can still buy.
 */
export async function getPurchaseSupplierOptions(
  companyId: string,
): Promise<PurchaseSupplierOption[]> {
  return prisma.businessPartner.findMany({
    where: {
      companyId,
      isActive: true,
      partnerType: { in: ["SUPPLIER", "BOTH"] },
    },
    orderBy: [{ name: "asc" }],
    select: { id: true, name: true, code: true },
  });
}

export interface PurchaseProductOption {
  id: string;
  name: string;
  sku: string;
  unit: string;
  purchasePrice: number;
  units: {
    id: string;
    unit: string;
    conversionFactor: number;
    sortOrder: number;
  }[];
}

export async function getPurchaseProductOptions(
  companyId: string,
): Promise<PurchaseProductOption[]> {
  const products = await prisma.product.findMany({
    where: { companyId, isActive: true },
    orderBy: { name: "asc" },
    take: 500,
    select: {
      id: true,
      name: true,
      sku: true,
      unit: true,
      purchasePrice: true,
      productUnits: {
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { unit: "asc" }],
        select: {
          id: true,
          unit: true,
          conversionFactor: true,
          sortOrder: true,
        },
      },
    },
  });

  return products.map((product) => ({
    id: product.id,
    name: product.name,
    sku: product.sku,
    unit: product.unit,
    purchasePrice: Number(product.purchasePrice),
    units: product.productUnits.map((unit) => ({
      id: unit.id,
      unit: unit.unit,
      conversionFactor: Number(unit.conversionFactor),
      sortOrder: unit.sortOrder,
    })),
  }));
}
