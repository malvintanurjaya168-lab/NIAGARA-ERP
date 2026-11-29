import { prisma } from "@/lib/prisma";
import { PAGE_SIZE } from "@/lib/constants";
import {
  getAllowedWarehouseIds,
  warehouseBranchWhere,
} from "@/lib/branch-access";
import type { CurrentUser } from "@/lib/auth-guards";

export interface OpnameSessionRow {
  id: string;
  opnameNumber: string;
  status: string;
  note: string | null;
  warehouse: { id: string; name: string };
  createdBy: string;
  lineCount: number;
  countedCount: number;
  varianceCount: number;
  createdAt: string;
}

export interface OpnameSessionListResult {
  items: OpnameSessionRow[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
}

export async function getOpnameSessions(
  companyId: string,
  page: number,
  user: CurrentUser,
): Promise<OpnameSessionListResult> {
  const safePage = Math.max(1, Math.floor(page));
  const where = {
    companyId,
    warehouseId: { in: await getAllowedWarehouseIds(user) },
  };

  const [total, sessions] = await Promise.all([
    prisma.stockOpnameSession.count({ where }),
    prisma.stockOpnameSession.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (safePage - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        opnameNumber: true,
        status: true,
        note: true,
        createdAt: true,
        warehouse: { select: { id: true, name: true } },
        createdBy: { select: { fullName: true } },
        _count: { select: { lines: true } },
        lines: {
          where: { countedQuantity: { not: null } },
          select: { expectedQuantity: true, countedQuantity: true },
        },
      },
    }),
  ]);

  return {
    items: sessions.map((session) => ({
      id: session.id,
      opnameNumber: session.opnameNumber,
      status: session.status,
      note: session.note,
      warehouse: session.warehouse,
      createdBy: session.createdBy.fullName,
      lineCount: session._count.lines,
      countedCount: session.lines.length,
      varianceCount: session.lines.filter(
        (line) =>
          line.countedQuantity !== null &&
          !line.countedQuantity.equals(line.expectedQuantity),
      ).length,
      createdAt: session.createdAt.toISOString(),
    })),
    total,
    page: safePage,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    pageSize: PAGE_SIZE,
  };
}

export interface OpnameLineRow {
  id: string;
  productId: string;
  sku: string;
  name: string;
  unit: string;
  expectedQuantity: number;
  countedQuantity: number | null;
  variance: number | null;
  countedBy: string | null;
  countedAt: string | null;
}

export interface OpnameSessionDetail {
  id: string;
  opnameNumber: string;
  status: string;
  note: string | null;
  warehouse: { id: string; name: string };
  createdBy: string;
  createdAt: string;
  countingStartedAt: string | null;
  submittedAt: string | null;
  postedAt: string | null;
  postedBy: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  lines: OpnameLineRow[];
  summary: {
    totalLines: number;
    countedLines: number;
    varianceLines: number;
    positiveVariance: number;
    negativeVariance: number;
  };
}

export async function getOpnameSessionDetail(
  companyId: string,
  sessionId: string,
  user: CurrentUser,
): Promise<OpnameSessionDetail | null> {
  const session = await prisma.stockOpnameSession.findFirst({
    where: {
      id: sessionId,
      companyId,
      warehouseId: { in: await getAllowedWarehouseIds(user) },
    },
    select: {
      id: true,
      opnameNumber: true,
      status: true,
      note: true,
      createdAt: true,
      countingStartedAt: true,
      submittedAt: true,
      postedAt: true,
      cancelledAt: true,
      warehouse: { select: { id: true, name: true } },
      createdBy: { select: { fullName: true } },
      postedBy: { select: { fullName: true } },
      cancelledBy: { select: { fullName: true } },
      lines: {
        orderBy: { product: { name: "asc" } },
        select: {
          id: true,
          productId: true,
          expectedQuantity: true,
          countedQuantity: true,
          countedAt: true,
          product: { select: { sku: true, name: true, unit: true } },
          countedBy: { select: { fullName: true } },
        },
      },
    },
  });

  if (!session) return null;

  const lines: OpnameLineRow[] = session.lines.map((line) => {
    const expected = Number(line.expectedQuantity);
    const counted =
      line.countedQuantity === null ? null : Number(line.countedQuantity);
    return {
      id: line.id,
      productId: line.productId,
      sku: line.product.sku,
      name: line.product.name,
      unit: line.product.unit,
      expectedQuantity: expected,
      countedQuantity: counted,
      variance: counted === null ? null : counted - expected,
      countedBy: line.countedBy?.fullName ?? null,
      countedAt: line.countedAt?.toISOString() ?? null,
    };
  });

  return {
    id: session.id,
    opnameNumber: session.opnameNumber,
    status: session.status,
    note: session.note,
    warehouse: session.warehouse,
    createdBy: session.createdBy.fullName,
    createdAt: session.createdAt.toISOString(),
    countingStartedAt: session.countingStartedAt?.toISOString() ?? null,
    submittedAt: session.submittedAt?.toISOString() ?? null,
    postedAt: session.postedAt?.toISOString() ?? null,
    postedBy: session.postedBy?.fullName ?? null,
    cancelledAt: session.cancelledAt?.toISOString() ?? null,
    cancelledBy: session.cancelledBy?.fullName ?? null,
    lines,
    summary: {
      totalLines: lines.length,
      countedLines: lines.filter((line) => line.countedQuantity !== null)
        .length,
      varianceLines: lines.filter((line) => line.variance !== 0).length,
      positiveVariance: lines
        .filter((line) => (line.variance ?? 0) > 0)
        .reduce((sum, line) => sum + (line.variance ?? 0), 0),
      negativeVariance: lines
        .filter((line) => (line.variance ?? 0) < 0)
        .reduce((sum, line) => sum - (line.variance ?? 0), 0),
    },
  };
}

export interface WarehouseOption {
  id: string;
  name: string;
  code: string;
}

export async function getActiveWarehouseOptions(
  companyId: string,
  user: CurrentUser,
): Promise<WarehouseOption[]> {
  return prisma.warehouse.findMany({
    where: {
      companyId,
      isActive: true,
      ...(await warehouseBranchWhere(user)),
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, code: true },
  });
}
