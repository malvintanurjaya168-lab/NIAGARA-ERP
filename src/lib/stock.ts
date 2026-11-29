import { Prisma } from "@/generated/prisma/client";
import { ActionError } from "@/lib/errors";
import { assertWarehouseBranchAccess } from "@/lib/branch-access";
import type { CurrentUser } from "@/lib/auth-guards";

type Tx = Prisma.TransactionClient;

export interface StockDeltaParams {
  companyId: string;
  productId: string;
  warehouseId: string;
  /** Signed change applied to the warehouse balance. */
  delta?: Prisma.Decimal;
  /** Absolute target for the warehouse balance (stock opname). */
  setQuantity?: Prisma.Decimal;
  /**
   * Skip the warehouse opname-lock check. ONLY for the stock-opname posting
   * path itself, which legitimately mutates a REVIEW-locked warehouse.
   */
  bypassOpnameLock?: boolean;
  /**
   * Authenticated actor. When provided, the warehouse's branch is validated
   * for write access inside this transaction before any balance changes.
   */
  actor?: CurrentUser;
}

export interface StockBalance {
  previousQuantity: Prisma.Decimal;
  newQuantity: Prisma.Decimal;
}

/**
 * Stock-opname warehouse lock.
 *
 * While a stock-opname session is COUNTING or REVIEW the warehouse is
 * movement-locked: every stock-mutating path must reject writes so the
 * physical count cannot go stale. DRAFT sessions never lock.
 *
 * Two mechanisms work together:
 *  - `lockWarehouseKeys` takes a PostgreSQL advisory transaction lock keyed
 *    per (company, warehouse). Stock mutations and count-start both acquire
 *    it, which serializes "check for active count" against "start counting".
 *  - `assertWarehousesNotCounting` rejects when an active COUNTING/REVIEW
 *    session exists. Called inside `applyStockDelta` (all engine writes) and
 *    explicitly by mutation paths that update balances directly.
 *
 * A partial unique index on stock_opname_sessions(company_id, warehouse_id)
 * WHERE status IN ('COUNTING','REVIEW') is the final DB-level guarantee that
 * two active counts can never coexist for one warehouse.
 */
export const OPNAME_ACTIVE_STATUSES = ["COUNTING", "REVIEW"] as const;

/** Acquire advisory xact locks for the given warehouses, sorted for deadlock safety. */
export async function lockWarehouseKeys(
  tx: Tx,
  companyId: string,
  warehouseIds: string[],
): Promise<void> {
  const ids = [...new Set(warehouseIds)].sort();
  for (const warehouseId of ids) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`opname:${companyId}:${warehouseId}`}))`;
  }
}

/** Throw CONFLICT when any of the warehouses has an active opname count. */
export async function assertWarehousesNotCounting(
  tx: Tx,
  companyId: string,
  warehouseIds: string[],
): Promise<void> {
  const ids = [...new Set(warehouseIds)];
  if (ids.length === 0) return;
  const active = await tx.stockOpnameSession.findFirst({
    where: {
      companyId,
      warehouseId: { in: ids },
      status: { in: [...OPNAME_ACTIVE_STATUSES] },
    },
    select: { opnameNumber: true, warehouseId: true, status: true },
    orderBy: { createdAt: "asc" },
  });
  if (active) {
    throw new ActionError(
      `Gudang sedang dalam proses stock opname ${active.opnameNumber} (${active.status}). Selesaikan atau batalkan opname terlebih dahulu.`,
      "CONFLICT",
    );
  }
}

/**
 * Atomically updates the per-warehouse balance (`product_stocks`) and the
 * company-wide total (`products.stock_quantity`) inside an existing
 * transaction.
 *
 * Invariant maintained:
 *   SUM(product_stocks.quantity) per product = products.stock_quantity
 *
 * Negative deltas are guarded by conditional updates on BOTH balances, so
 * concurrent checkouts/adjustments cannot oversell. Callers must create the
 * matching `stock_movements` row themselves (they own the reason/reference).
 */
export async function applyStockDelta(
  tx: Tx,
  params: StockDeltaParams,
): Promise<StockBalance> {
  const { companyId, productId, warehouseId } = params;

  if (params.actor) {
    await assertWarehouseBranchAccess(tx, params.actor, warehouseId, {
      forWrite: true,
    });
  }

  if (!params.bypassOpnameLock) {
    await assertWarehousesNotCounting(tx, companyId, [warehouseId]);
  }

  const stock = await tx.productStock.findUnique({
    where: {
      companyId_productId_warehouseId: { companyId, productId, warehouseId },
    },
    select: { quantity: true },
  });

  const previous = stock?.quantity ?? new Prisma.Decimal(0);

  let next: Prisma.Decimal;
  let delta: Prisma.Decimal;
  if (params.setQuantity !== undefined) {
    next = params.setQuantity;
    delta = next.sub(previous);
  } else {
    if (params.delta === undefined) {
      throw new ActionError("Perubahan stok tidak valid.", "VALIDATION");
    }
    delta = params.delta;
    next = previous.add(delta);
  }

  if (next.lt(0)) {
    throw new ActionError(
      "Stok tidak mencukupi untuk perubahan ini.",
      "BUSINESS",
    );
  }

  if (delta.eq(0) && params.setQuantity === undefined) {
    return { previousQuantity: previous, newQuantity: next };
  }

  const decrement = delta.lt(0) ? delta.neg() : null;

  const stockUpdated = await tx.productStock.updateMany({
    where: {
      companyId,
      productId,
      warehouseId,
      ...(decrement ? { quantity: { gte: decrement } } : {}),
    },
    data: { quantity: { increment: delta } },
  });

  if (stockUpdated.count === 0) {
    if (decrement) {
      throw new ActionError(
        "Stok di gudang ini berubah atau tidak mencukupi. Muat ulang halaman dan coba lagi.",
        "CONFLICT",
      );
    }
    // No balance row yet and the delta is non-negative: create it.
    await tx.productStock.create({
      data: { companyId, productId, warehouseId, quantity: next },
    });
  }

  const productUpdated = await tx.product.updateMany({
    where: {
      id: productId,
      companyId,
      ...(decrement ? { stockQuantity: { gte: decrement } } : {}),
    },
    data: { stockQuantity: { increment: delta } },
  });

  if (productUpdated.count === 0) {
    throw new ActionError(
      "Total stok perusahaan berubah atau tidak mencukupi. Muat ulang halaman dan coba lagi.",
      "CONFLICT",
    );
  }

  return { previousQuantity: previous, newQuantity: next };
}
