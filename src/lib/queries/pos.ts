import { prisma } from "@/lib/prisma";
import {
  getAllowedWarehouseIds,
  warehouseBranchWhere,
} from "@/lib/branch-access";
import type { CurrentUser } from "@/lib/auth-guards";

export interface PosUnit {
  id: string;
  unit: string;
  conversionFactor: number;
  sellingPriceOverride: number | null;
  sortOrder: number;
}

export interface PosProduct {
  id: string;
  name: string;
  sku: string;
  unit: string;
  sellingPrice: number;
  /** Active alternate units (base unit is implicit). */
  units: PosUnit[];
  /** Available quantity in the selected warehouse (ProductStock, base units). */
  stockQuantity: number;
  category: { id: string; name: string } | null;
}

export interface PosWarehouse {
  id: string;
  code: string;
  name: string;
  isDefault: boolean;
}

export async function getPosWarehouses(
  companyId: string,
  user: CurrentUser,
): Promise<PosWarehouse[]> {
  return prisma.warehouse.findMany({
    where: {
      companyId,
      isActive: true,
      ...(await warehouseBranchWhere(user)),
    },
    orderBy: [{ isDefault: "desc" }, { code: "asc" }],
    select: { id: true, code: true, name: true, isDefault: true },
  });
}

export async function getPosCatalog(
  companyId: string,
  warehouseId: string,
  user: CurrentUser,
): Promise<PosProduct[]> {
  // Non-disclosing: an out-of-scope warehouse yields an empty catalog.
  const allowedWarehouseIds = await getAllowedWarehouseIds(user);
  if (!allowedWarehouseIds.includes(warehouseId)) return [];
  const products = await prisma.product.findMany({
    where: { companyId, isActive: true },
    orderBy: { name: "asc" },
    take: 500,
    select: {
      id: true,
      name: true,
      sku: true,
      unit: true,
      sellingPrice: true,
      category: { select: { id: true, name: true } },
      productUnits: {
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { unit: "asc" }],
        select: {
          id: true,
          unit: true,
          conversionFactor: true,
          sellingPriceOverride: true,
          sortOrder: true,
        },
      },
    },
  });

  const stocks = await prisma.productStock.findMany({
    where: {
      companyId,
      warehouseId,
      productId: { in: products.map((product) => product.id) },
    },
    select: { productId: true, quantity: true },
  });
  const stockByProduct = new Map(
    stocks.map((stock) => [stock.productId, Number(stock.quantity)]),
  );

  return products.map((product) => ({
    id: product.id,
    name: product.name,
    sku: product.sku,
    unit: product.unit,
    sellingPrice: Number(product.sellingPrice),
    units: product.productUnits.map((unit) => ({
      id: unit.id,
      unit: unit.unit,
      conversionFactor: Number(unit.conversionFactor),
      sellingPriceOverride:
        unit.sellingPriceOverride === null
          ? null
          : Number(unit.sellingPriceOverride),
      sortOrder: unit.sortOrder,
    })),
    stockQuantity: stockByProduct.get(product.id) ?? 0,
    category: product.category,
  }));
}

export interface PosCustomer {
  id: string;
  name: string;
  code: string | null;
}

/** Active partners that may receive a sale (CUSTOMER or BOTH). */
export async function getPosCustomers(companyId: string): Promise<PosCustomer[]> {
  return prisma.businessPartner.findMany({
    where: {
      companyId,
      isActive: true,
      partnerType: { in: ["CUSTOMER", "BOTH"] },
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, code: true },
  });
}
