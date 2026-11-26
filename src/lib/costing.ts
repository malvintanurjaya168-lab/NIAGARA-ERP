import { Prisma } from "@/generated/prisma/client";
import { ActionError } from "@/lib/errors";

type Tx = Prisma.TransactionClient;

export type CostingMethod = "LAST_COST" | "WEIGHTED_AVERAGE" | "FIFO";
export type CostLayerSource =
  | "OPENING"
  | "PURCHASE_RECEIPT"
  | "STOCK_IN"
  | "SALE_VOID_RETURN";

const MONEY_ROUND = {
  rounding: Prisma.Decimal.ROUND_HALF_UP,
  decimalPlaces: 2,
} as const;

const COST_ROUND = {
  rounding: Prisma.Decimal.ROUND_HALF_UP,
  decimalPlaces: 6,
} as const;

/**
 * Returns the company's configured costing method. LAST_COST is the default
 * and preserves the pre-4D behavior exactly (engine calls become no-ops).
 */
export async function getCostingMethod(
  tx: Tx,
  companyId: string,
): Promise<CostingMethod> {
  const company = await tx.company.findUnique({
    where: { id: companyId },
    select: { costingMethod: true },
  });
  return (company?.costingMethod as CostingMethod | undefined) ?? "LAST_COST";
}

function isActive(method: CostingMethod): method is "WEIGHTED_AVERAGE" | "FIFO" {
  return method !== "LAST_COST";
}

// ---------------------------------------------------------------------------
// Inbound cost
// ---------------------------------------------------------------------------

export interface InboundCostParams {
  companyId: string;
  productId: string;
  /** Quantity in BASE units. Must be > 0. */
  quantity: Prisma.Decimal;
  /** Unit cost per BASE unit. */
  unitCost: Prisma.Decimal;
  sourceType: CostLayerSource;
  /** Unique-per-source identifier (receipt item id, movement id, product id…). */
  sourceId: string;
}

/**
 * Records the cost of inbound stock inside the same transaction as the stock
 * increase. LAST_COST is a no-op (Product.purchasePrice remains the reference).
 */
export async function recordCostInbound(
  tx: Tx,
  params: InboundCostParams,
): Promise<void> {
  const method = await getCostingMethod(tx, params.companyId);
  if (!isActive(method) || params.quantity.lte(0)) return;

  if (method === "FIFO") {
    await tx.inventoryCostLayer.create({
      data: {
        companyId: params.companyId,
        productId: params.productId,
        sourceType: params.sourceType,
        sourceId: params.sourceId,
        quantityIn: params.quantity,
        quantityRemaining: params.quantity,
        unitCost: params.unitCost,
        receivedAt: new Date(),
      },
    });
    return;
  }

  // WEIGHTED_AVERAGE — blend into the running balance.
  const existing = await tx.productCostBalance.findUnique({
    where: {
      companyId_productId: {
        companyId: params.companyId,
        productId: params.productId,
      },
    },
  });

  const inboundValue = params.quantity.mul(params.unitCost);

  if (!existing) {
    await tx.productCostBalance.create({
      data: {
        companyId: params.companyId,
        productId: params.productId,
        averageUnitCost: params.unitCost.toDecimalPlaces(
          COST_ROUND.decimalPlaces,
          COST_ROUND.rounding,
        ),
        totalQuantity: params.quantity,
        totalValue: inboundValue.toDecimalPlaces(
          COST_ROUND.decimalPlaces,
          COST_ROUND.rounding,
        ),
      },
    });
    return;
  }

  const newQuantity = existing.totalQuantity.add(params.quantity);
  const newValue = existing.totalValue.add(inboundValue);
  const newAverage = newQuantity.gt(0)
    ? newValue.div(newQuantity)
    : new Prisma.Decimal(0);

  const claimed = await tx.productCostBalance.updateMany({
    where: {
      companyId: params.companyId,
      productId: params.productId,
      totalQuantity: existing.totalQuantity,
      totalValue: existing.totalValue,
    },
    data: {
      averageUnitCost: newAverage.toDecimalPlaces(
        COST_ROUND.decimalPlaces,
        COST_ROUND.rounding,
      ),
      totalQuantity: newQuantity,
      totalValue: newValue.toDecimalPlaces(
        COST_ROUND.decimalPlaces,
        COST_ROUND.rounding,
      ),
    },
  });
  if (claimed.count === 0) {
    throw new ActionError(
      "Data biaya rata-rata berubah oleh proses lain. Muat ulang dan coba lagi.",
      "CONFLICT",
    );
  }
}

// ---------------------------------------------------------------------------
// Outbound cost
// ---------------------------------------------------------------------------

export interface OutboundCostParams {
  companyId: string;
  productId: string;
  /** Quantity in BASE units leaving stock. Must be > 0. */
  quantity: Prisma.Decimal;
  referenceType: string;
  referenceId: string;
  /** Set for sale lines so void can restore exact consumptions. */
  saleId?: string;
  saleItemId?: string;
}

/**
 * Records the cost of outbound stock inside the same transaction as the stock
 * decrease. Returns the line COGS (IDR, 2dp) for FIFO/WEIGHTED_AVERAGE, or
 * null for LAST_COST (caller keeps using purchaseCostSnapshot).
 */
export async function consumeCostOutbound(
  tx: Tx,
  params: OutboundCostParams,
): Promise<Prisma.Decimal | null> {
  const method = await getCostingMethod(tx, params.companyId);
  if (!isActive(method) || params.quantity.lte(0)) return null;

  if (method === "WEIGHTED_AVERAGE") {
    const balance = await tx.productCostBalance.findUnique({
      where: {
        companyId_productId: {
          companyId: params.companyId,
          productId: params.productId,
        },
      },
    });
    if (!balance || balance.totalQuantity.lt(params.quantity)) {
      throw new ActionError(
        "Data biaya rata-rata tidak mencukupi atau belum diinisialisasi. Jalankan inisialisasi costing terlebih dahulu.",
        "BUSINESS",
      );
    }

    const cogs = params.quantity
      .mul(balance.averageUnitCost)
      .toDecimalPlaces(MONEY_ROUND.decimalPlaces, MONEY_ROUND.rounding);
    const newQuantity = balance.totalQuantity.sub(params.quantity);
    const newValue = newQuantity.gt(0)
      ? newQuantity.mul(balance.averageUnitCost)
      : new Prisma.Decimal(0);

    const claimed = await tx.productCostBalance.updateMany({
      where: {
        companyId: params.companyId,
        productId: params.productId,
        totalQuantity: balance.totalQuantity,
        totalValue: balance.totalValue,
      },
      data: {
        totalQuantity: newQuantity,
        totalValue: newValue.toDecimalPlaces(
          COST_ROUND.decimalPlaces,
          COST_ROUND.rounding,
        ),
      },
    });
    if (claimed.count === 0) {
      throw new ActionError(
        "Data biaya rata-rata berubah oleh proses lain. Muat ulang dan coba lagi.",
        "CONFLICT",
      );
    }
    return cogs;
  }

  // FIFO — consume oldest layers first.
  const layers = await tx.inventoryCostLayer.findMany({
    where: {
      companyId: params.companyId,
      productId: params.productId,
      quantityRemaining: { gt: 0 },
    },
    orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      quantityRemaining: true,
      unitCost: true,
    },
  });

  const available = layers.reduce(
    (sum, layer) => sum.add(layer.quantityRemaining),
    new Prisma.Decimal(0),
  );
  if (available.lt(params.quantity)) {
    throw new ActionError(
      "Layer biaya FIFO tidak mencukupi untuk pengeluaran ini. Periksa rekonsiliasi costing.",
      "BUSINESS",
    );
  }

  let remaining = params.quantity;
  let totalCogs = new Prisma.Decimal(0);

  for (const layer of layers) {
    if (remaining.lte(0)) break;
    const take = Prisma.Decimal.min(remaining, layer.quantityRemaining);

    const claimed = await tx.inventoryCostLayer.updateMany({
      where: {
        id: layer.id,
        companyId: params.companyId,
        quantityRemaining: layer.quantityRemaining,
      },
      data: { quantityRemaining: { decrement: take } },
    });
    if (claimed.count === 0) {
      throw new ActionError(
        "Layer biaya berubah oleh proses lain. Muat ulang dan coba lagi.",
        "CONFLICT",
      );
    }

    const portionCost = take
      .mul(layer.unitCost)
      .toDecimalPlaces(MONEY_ROUND.decimalPlaces, MONEY_ROUND.rounding);
    totalCogs = totalCogs.add(portionCost);

    await tx.inventoryCostConsumption.create({
      data: {
        companyId: params.companyId,
        productId: params.productId,
        layerId: layer.id,
        saleId: params.saleId ?? null,
        saleItemId: params.saleItemId ?? null,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        quantity: take,
        unitCost: layer.unitCost,
        costAmount: portionCost,
      },
    });

    remaining = remaining.sub(take);
  }

  return totalCogs.toDecimalPlaces(MONEY_ROUND.decimalPlaces, MONEY_ROUND.rounding);
}

// ---------------------------------------------------------------------------
// Sale void restoration
// ---------------------------------------------------------------------------

export interface VoidSaleItemCost {
  id: string;
  productId: string;
  baseQuantity: Prisma.Decimal;
  purchaseCostSnapshot: Prisma.Decimal;
  costAmount: Prisma.Decimal | null;
}

/**
 * Restores cost records for a voided sale inside the same transaction as the
 * stock restoration. Original consumption rows are never deleted — reversals
 * are separate rows linked via reversesConsumptionId (unique → restore once).
 */
export async function restoreSaleCost(
  tx: Tx,
  params: {
    companyId: string;
    saleId: string;
    items: VoidSaleItemCost[];
  },
): Promise<void> {
  const method = await getCostingMethod(tx, params.companyId);
  if (!isActive(method)) return;

  for (const item of params.items) {
    if (method === "WEIGHTED_AVERAGE") {
      const restoredValue =
        item.costAmount ??
        item.purchaseCostSnapshot.mul(item.baseQuantity);
      const balance = await tx.productCostBalance.findUnique({
        where: {
          companyId_productId: {
            companyId: params.companyId,
            productId: item.productId,
          },
        },
      });
      const newQuantity = (balance?.totalQuantity ?? new Prisma.Decimal(0)).add(
        item.baseQuantity,
      );
      const newValue = (balance?.totalValue ?? new Prisma.Decimal(0)).add(
        restoredValue,
      );
      const newAverage = newQuantity.gt(0)
        ? newValue.div(newQuantity)
        : new Prisma.Decimal(0);

      if (balance) {
        const claimed = await tx.productCostBalance.updateMany({
          where: {
            companyId: params.companyId,
            productId: item.productId,
            totalQuantity: balance.totalQuantity,
          },
          data: {
            averageUnitCost: newAverage.toDecimalPlaces(
              COST_ROUND.decimalPlaces,
              COST_ROUND.rounding,
            ),
            totalQuantity: newQuantity,
            totalValue: newValue.toDecimalPlaces(
              COST_ROUND.decimalPlaces,
              COST_ROUND.rounding,
            ),
          },
        });
        if (claimed.count === 0) {
          throw new ActionError(
            "Data biaya rata-rata berubah oleh proses lain. Muat ulang dan coba lagi.",
            "CONFLICT",
          );
        }
      } else {
        await tx.productCostBalance.create({
          data: {
            companyId: params.companyId,
            productId: item.productId,
            averageUnitCost: newAverage.toDecimalPlaces(
              COST_ROUND.decimalPlaces,
              COST_ROUND.rounding,
            ),
            totalQuantity: newQuantity,
            totalValue: newValue.toDecimalPlaces(
              COST_ROUND.decimalPlaces,
              COST_ROUND.rounding,
            ),
          },
        });
      }
      continue;
    }

    // FIFO — restore exact consumed layer portions, or seed a return layer
    // for legacy sales that predate costing activation.
    const consumptions = await tx.inventoryCostConsumption.findMany({
      where: {
        companyId: params.companyId,
        saleItemId: item.id,
        reversesConsumptionId: null,
      },
      select: {
        id: true,
        layerId: true,
        saleId: true,
        quantity: true,
        unitCost: true,
        costAmount: true,
      },
    });

    if (consumptions.length === 0) {
      await tx.inventoryCostLayer.create({
        data: {
          companyId: params.companyId,
          productId: item.productId,
          sourceType: "SALE_VOID_RETURN",
          sourceId: item.id,
          quantityIn: item.baseQuantity,
          quantityRemaining: item.baseQuantity,
          unitCost: item.purchaseCostSnapshot,
          receivedAt: new Date(),
        },
      });
      continue;
    }

    for (const consumption of consumptions) {
      const alreadyReversed = await tx.inventoryCostConsumption.findFirst({
        where: {
          companyId: params.companyId,
          reversesConsumptionId: consumption.id,
        },
        select: { id: true },
      });
      if (alreadyReversed) continue;

      await tx.inventoryCostConsumption.create({
        data: {
          companyId: params.companyId,
          productId: item.productId,
          layerId: consumption.layerId,
          saleId: consumption.saleId ?? params.saleId,
          saleItemId: item.id,
          referenceType: "SALE_VOID",
          referenceId: params.saleId,
          quantity: consumption.quantity,
          unitCost: consumption.unitCost,
          costAmount: consumption.costAmount,
          reversesConsumptionId: consumption.id,
        },
      });

      await tx.inventoryCostLayer.updateMany({
        where: { id: consumption.layerId, companyId: params.companyId },
        data: { quantityRemaining: { increment: consumption.quantity } },
      });
    }
  }
}

/**
 * Authoritative line COGS: the costing engine's recorded amount when present,
 * otherwise the legacy last-cost snapshot math. Historical rows are never
 * rewritten — costAmount is only populated for FIFO/WEIGHTED_AVERAGE sales.
 */
export function effectiveItemCOGS(item: {
  costAmount: Prisma.Decimal | null;
  purchaseCostSnapshot: Prisma.Decimal;
  baseQuantity: Prisma.Decimal;
}): Prisma.Decimal {
  return (
    item.costAmount ??
    item.purchaseCostSnapshot.mul(item.baseQuantity)
  );
}

// ---------------------------------------------------------------------------
// Reconciliation (read-only)
// ---------------------------------------------------------------------------

export interface CostReconciliationRow {
  productId: string;
  stockQuantity: Prisma.Decimal;
  costQuantity: Prisma.Decimal | null;
  mismatched: boolean;
}

/**
 * Read-only check that physical stock and cost records agree per product.
 * Used by the costing initialization gate and diagnostics.
 */
export async function getCostReconciliation(
  tx: Tx,
  companyId: string,
): Promise<CostReconciliationRow[]> {
  const method = await getCostingMethod(tx, companyId);
  const products = await tx.product.findMany({
    where: { companyId },
    select: { id: true, stockQuantity: true },
  });

  const rows: CostReconciliationRow[] = [];
  for (const product of products) {
    let costQuantity: Prisma.Decimal | null = null;
    if (method === "FIFO") {
      const agg = await tx.inventoryCostLayer.aggregate({
        where: { companyId, productId: product.id },
        _sum: { quantityRemaining: true },
      });
      costQuantity = agg._sum.quantityRemaining ?? new Prisma.Decimal(0);
    } else if (method === "WEIGHTED_AVERAGE") {
      const balance = await tx.productCostBalance.findUnique({
        where: { companyId_productId: { companyId, productId: product.id } },
        select: { totalQuantity: true },
      });
      costQuantity = balance?.totalQuantity ?? null;
    }
    rows.push({
      productId: product.id,
      stockQuantity: product.stockQuantity,
      costQuantity,
      mismatched:
        costQuantity !== null && !costQuantity.equals(product.stockQuantity),
    });
  }
  return rows;
}
