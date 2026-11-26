import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { CostingMethod } from "@/lib/costing";

export interface CostingPreview {
  method: CostingMethod;
  activatedAt: Date | null;
  productCount: number;
  productsWithStock: number;
  totalBaseQuantity: number;
  estimatedValue: number;
  existingLayers: number;
  existingBalances: number;
  stockInvariantOk: boolean;
}

/** Read-only preview shown to the OWNER before activating FIFO/Weighted Average. */
export async function getCostingPreview(
  companyId: string,
): Promise<CostingPreview | null> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { costingMethod: true, costingActivatedAt: true },
  });
  if (!company) return null;

  const [
    productCount,
    stockAgg,
    valueAgg,
    existingLayers,
    existingBalances,
    mismatches,
  ] = await Promise.all([
    prisma.product.count({ where: { companyId } }),
    prisma.product.aggregate({
      where: { companyId, stockQuantity: { gt: 0 } },
      _count: { _all: true },
      _sum: { stockQuantity: true },
    }),
    prisma.product.findMany({
      where: { companyId },
      select: { stockQuantity: true, purchasePrice: true },
    }),
    prisma.inventoryCostLayer.count({ where: { companyId } }),
    prisma.productCostBalance.count({ where: { companyId } }),
    prisma.$queryRaw<{ count: bigint }[]>`
      SELECT COUNT(*)::bigint AS count
      FROM products p
      WHERE p.company_id = ${companyId}::uuid
        AND p.stock_quantity <> COALESCE((
          SELECT SUM(ps.quantity) FROM product_stocks ps
          WHERE ps.company_id = p.company_id AND ps.product_id = p.id
        ), 0)
    `,
  ]);

  const estimatedValue = valueAgg.reduce(
    (sum, product) =>
      sum.add(product.stockQuantity.mul(product.purchasePrice)),
    new Prisma.Decimal(0),
  );

  return {
    method: company.costingMethod as CostingMethod,
    activatedAt: company.costingActivatedAt,
    productCount,
    productsWithStock: stockAgg._count._all,
    totalBaseQuantity: Number(stockAgg._sum.stockQuantity ?? 0),
    estimatedValue: Number(estimatedValue),
    existingLayers,
    existingBalances,
    stockInvariantOk: Number(mismatches[0]?.count ?? 0) === 0,
  };
}

/** Lightweight method lookup for UI hints. */
export async function getCompanyCostingMethod(
  companyId: string,
): Promise<CostingMethod> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { costingMethod: true },
  });
  return (company?.costingMethod as CostingMethod) ?? "LAST_COST";
}

/** Company-wide inventory valuation respecting the active costing method. */
export async function getInventoryValuation(
  companyId: string,
): Promise<{ method: CostingMethod; totalValue: number }> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { costingMethod: true },
  });
  const method = (company?.costingMethod as CostingMethod) ?? "LAST_COST";

  if (method === "WEIGHTED_AVERAGE") {
    const agg = await prisma.productCostBalance.aggregate({
      where: { companyId },
      _sum: { totalValue: true },
    });
    return { method, totalValue: Number(agg._sum.totalValue ?? 0) };
  }

  if (method === "FIFO") {
    const layers = await prisma.inventoryCostLayer.findMany({
      where: { companyId, quantityRemaining: { gt: 0 } },
      select: { quantityRemaining: true, unitCost: true },
    });
    const total = layers.reduce(
      (sum, layer) => sum.add(layer.quantityRemaining.mul(layer.unitCost)),
      new Prisma.Decimal(0),
    );
    return { method, totalValue: Number(total) };
  }

  const products = await prisma.product.findMany({
    where: { companyId },
    select: { stockQuantity: true, purchasePrice: true },
  });
  const total = products.reduce(
    (sum, product) => sum.add(product.stockQuantity.mul(product.purchasePrice)),
    new Prisma.Decimal(0),
  );
  return { method, totalValue: Number(total) };
}

/**
 * Per-product inventory value under the active method. Returns null when the
 * method has no cost record for the product (caller falls back to last-cost).
 */
export async function getProductCostValue(
  companyId: string,
  productId: string,
): Promise<{ method: CostingMethod; value: number | null }> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { costingMethod: true },
  });
  const method = (company?.costingMethod as CostingMethod) ?? "LAST_COST";

  if (method === "WEIGHTED_AVERAGE") {
    const balance = await prisma.productCostBalance.findUnique({
      where: { companyId_productId: { companyId, productId } },
      select: { totalValue: true },
    });
    return { method, value: balance ? Number(balance.totalValue) : null };
  }

  if (method === "FIFO") {
    const layers = await prisma.inventoryCostLayer.findMany({
      where: { companyId, productId, quantityRemaining: { gt: 0 } },
      select: { quantityRemaining: true, unitCost: true },
    });
    const total = layers.reduce(
      (sum, layer) => sum.add(layer.quantityRemaining.mul(layer.unitCost)),
      new Prisma.Decimal(0),
    );
    return { method, value: Number(total) };
  }

  return { method, value: null };
}
