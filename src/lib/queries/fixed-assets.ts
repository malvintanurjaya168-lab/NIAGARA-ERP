import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";

export interface FixedAssetListItem {
  id: string;
  code: string;
  name: string;
  category: string | null;
  acquisitionDate: Date;
  cost: Prisma.Decimal;
  salvageValue: Prisma.Decimal;
  usefulLifeMonths: number;
  monthlyDepreciation: Prisma.Decimal;
  accumulatedDepreciation: Prisma.Decimal;
  status: string;
  depreciatedPeriods: number;
  netBookValue: Prisma.Decimal;
}

/** Current depreciation period "YYYY-MM" (UTC). */
export function currentPeriodMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function getFixedAssetStats(companyId: string) {
  const [assets, depreciations] = await Promise.all([
    prisma.fixedAsset.findMany({
      where: { companyId },
      select: { status: true, cost: true, accumulatedDepreciation: true },
    }),
    prisma.fixedAssetDepreciation.findMany({
      where: { companyId },
      select: { id: true },
    }),
  ]);
  const stats = {
    total: assets.length,
    active: 0,
    fullyDepreciated: 0,
    disposed: 0,
    cost: 0,
    accumulated: 0,
    periods: depreciations.length,
  };
  for (const asset of assets) {
    stats.cost += Number(asset.cost);
    stats.accumulated += Number(asset.accumulatedDepreciation);
    if (asset.status === "ACTIVE") stats.active += 1;
    else if (asset.status === "FULLY_DEPRECIATED") stats.fullyDepreciated += 1;
    else stats.disposed += 1;
  }
  return stats;
}

export async function getFixedAssetList(companyId: string): Promise<FixedAssetListItem[]> {
  const [assets, depreciations] = await Promise.all([
    prisma.fixedAsset.findMany({
      where: { companyId },
      orderBy: { code: "asc" },
    }),
    prisma.fixedAssetDepreciation.findMany({
      where: { companyId },
      select: { fixedAssetId: true },
    }),
  ]);
  const counts = new Map<string, number>();
  for (const row of depreciations) {
    counts.set(row.fixedAssetId, (counts.get(row.fixedAssetId) ?? 0) + 1);
  }
  return assets.map((asset) => ({
    id: asset.id,
    code: asset.code,
    name: asset.name,
    category: asset.category,
    acquisitionDate: asset.acquisitionDate,
    cost: asset.cost,
    salvageValue: asset.salvageValue,
    usefulLifeMonths: asset.usefulLifeMonths,
    monthlyDepreciation: asset.monthlyDepreciation,
    accumulatedDepreciation: asset.accumulatedDepreciation,
    status: asset.status,
    depreciatedPeriods: counts.get(asset.id) ?? 0,
    netBookValue: asset.cost.minus(asset.accumulatedDepreciation),
  }));
}
