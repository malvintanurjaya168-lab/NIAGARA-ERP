import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { PAGE_SIZE, type StockMovementFilter } from "@/lib/constants";
import { getAllowedWarehouseIds } from "@/lib/branch-access";
import type { CurrentUser } from "@/lib/auth-guards";

export interface StockCardProduct {
  id: string;
  sku: string;
  name: string;
  unit: string;
}

export type ProductOption = StockCardProduct;

export async function getProductOptions(
  companyId: string,
): Promise<ProductOption[]> {
  return prisma.product.findMany({
    where: { companyId },
    orderBy: { name: "asc" },
    select: { id: true, sku: true, name: true, unit: true },
  });
}

export interface StockCardMovement {
  id: string;
  movementType: string;
  quantityDelta: number;
  runningBalance: number;
  reason: string;
  referenceType: string | null;
  referenceId: string | null;
  warehouseId: string | null;
  warehouseName: string | null;
  createdAt: string;
  createdBy: string;
}

export interface StockCardResult {
  product: StockCardProduct;
  openingBalance: number;
  closingBalance: number;
  items: StockCardMovement[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
  /** True when legacy movements exist without a warehouse assignment. */
  hasUnassignedWarehouseMovements: boolean;
}

interface CardParams {
  companyId: string;
  user: CurrentUser;
  productId: string;
  warehouseId?: string;
  from?: Date;
  to?: Date;
  type?: StockMovementFilter;
  q?: string;
  page?: number;
}

/**
 * Kartu stok: chronological stock_movements ledger for one product with a
 * running balance. The opening balance is the sum of all in-scope deltas
 * before `from`; running balances are computed over the complete filtered
 * series before pagination so page N always shows correct balances.
 *
 * Scope note: `warehouseId` undefined means "all warehouses" and includes
 * legacy movements whose warehouse_id is NULL (reported via
 * hasUnassignedWarehouseMovements). Opening balance uses only product +
 * warehouse scope — type/keyword filters apply to listed rows only.
 */
export async function getStockCard({
  companyId,
  user,
  productId,
  warehouseId,
  from,
  to,
  type = "all",
  q,
  page = 1,
}: CardParams): Promise<StockCardResult | null> {
  const product = await prisma.product.findFirst({
    where: { id: productId, companyId },
    select: { id: true, sku: true, name: true, unit: true },
  });
  if (!product) return null;

  const safePage = Math.max(1, Math.floor(page));
  const search = q?.trim();

  const allowedWarehouseIds = await getAllowedWarehouseIds(user);
  if (warehouseId && !allowedWarehouseIds.includes(warehouseId)) {
    return null;
  }

  const scopeWhere: Prisma.StockMovementWhereInput = {
    companyId,
    productId,
    ...(warehouseId
      ? { warehouseId }
      : // Legacy NULL-warehouse movements carry no branch and stay visible.
        {
          OR: [
            { warehouseId: null },
            { warehouseId: { in: allowedWarehouseIds } },
          ],
        }),
  };

  // Date-scoped movement set: running balances are always computed over the
  // FULL in-scope series so they reflect the true stock position. Movement
  // type and keyword filters only narrow which rows are displayed.
  const dateWhere: Prisma.StockMovementWhereInput = {
    ...scopeWhere,
    ...(from || to
      ? {
          createdAt: {
            ...(from ? { gte: from } : {}),
            ...(to ? { lte: to } : {}),
          },
        }
      : {}),
  };

  const [opening, movements, unassigned] = await Promise.all([
    // Without a `from` bound the opening balance is zero — the aggregate
    // must not sum the displayed series or balances would double-count.
    from
      ? prisma.stockMovement.aggregate({
          where: {
            ...scopeWhere,
            createdAt: { lt: from },
          },
          _sum: { quantityDelta: true },
        })
      : Promise.resolve({ _sum: { quantityDelta: null } }),
    prisma.stockMovement.findMany({
      where: dateWhere,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        movementType: true,
        quantityDelta: true,
        reason: true,
        referenceType: true,
        referenceId: true,
        warehouseId: true,
        createdAt: true,
        createdBy: { select: { fullName: true } },
        warehouse: { select: { name: true } },
      },
    }),
    warehouseId
      ? Promise.resolve(0)
      : prisma.stockMovement.count({
          where: {
            ...dateWhere,
            warehouseId: null,
          },
        }),
  ]);

  const openingBalance = Number(opening._sum.quantityDelta ?? 0);

  // Running balances over the complete date-scoped series (ascending).
  let running = openingBalance;
  const needle = search?.toLowerCase();
  const balanced = movements
    .map((movement) => {
      running += Number(movement.quantityDelta);
      return { movement, running };
    })
    .filter(({ movement }) => {
      if (type !== "all" && movement.movementType !== type) return false;
      if (!needle) return true;
      return [movement.reason, movement.referenceId, movement.referenceType]
        .filter((value): value is string => typeof value === "string")
        .some((value) => value.toLowerCase().includes(needle));
    });

  const closingBalance = running;
  const total = balanced.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const start = (safePage - 1) * PAGE_SIZE;
  const pageRows = balanced.slice(start, start + PAGE_SIZE).reverse();

  return {
    product,
    openingBalance,
    closingBalance,
    items: pageRows.map(({ movement, running: balance }) => ({
      id: movement.id,
      movementType: movement.movementType,
      quantityDelta: Number(movement.quantityDelta),
      runningBalance: balance,
      reason: movement.reason,
      referenceType: movement.referenceType,
      referenceId: movement.referenceId,
      warehouseId: movement.warehouseId,
      warehouseName: movement.warehouse?.name ?? null,
      createdAt: movement.createdAt.toISOString(),
      createdBy: movement.createdBy.fullName,
    })),
    total,
    page: safePage,
    pageCount,
    pageSize: PAGE_SIZE,
    hasUnassignedWarehouseMovements: unassigned > 0,
  };
}
