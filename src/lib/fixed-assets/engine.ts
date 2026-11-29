import { Prisma } from "@/generated/prisma/client";

/**
 * Pure straight-line depreciation math (Feature 19).
 *
 * Conventions:
 * - Depreciable base = cost - salvageValue (never negative).
 * - Monthly charge = roundMoney(base / usefulLifeMonths), HALF_UP 2dp.
 * - Depreciation starts the month AFTER the acquisition month and runs for
 *   exactly usefulLifeMonths periods; the final period absorbs rounding
 *   drift so total depreciation equals the depreciable base exactly.
 * - periodMonth is "YYYY-MM".
 */

export function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function depreciableBase(
  cost: Prisma.Decimal,
  salvageValue: Prisma.Decimal,
): Prisma.Decimal {
  const base = cost.minus(salvageValue);
  return base.lt(0) ? new Prisma.Decimal(0) : base;
}

export function monthlyDepreciation(
  cost: Prisma.Decimal,
  salvageValue: Prisma.Decimal,
  usefulLifeMonths: number,
): Prisma.Decimal {
  const base = depreciableBase(cost, salvageValue);
  if (base.isZero() || usefulLifeMonths <= 0) return new Prisma.Decimal(0);
  return roundMoney(base.div(usefulLifeMonths));
}

/** "2026-03" -> last day of that month (journal entryDate). */
export function periodEndDate(periodMonth: string): Date {
  const [year, month] = periodMonth.split("-").map(Number);
  // Day 0 of next month = last day of this month.
  return new Date(Date.UTC(year, month, 0));
}

/** Months since epoch index for "YYYY-MM" comparisons. */
export function periodIndex(periodMonth: string): number {
  const [year, month] = periodMonth.split("-").map(Number);
  return year * 12 + (month - 1);
}

export function formatPeriodIndex(index: number): string {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${String(month).padStart(2, "0")}`;
}

/**
 * First depreciable period = month after acquisition month.
 * Last depreciable period = acquisition month + usefulLifeMonths - 1.
 */
export function depreciationWindow(
  acquisitionMonth: string,
  usefulLifeMonths: number,
): { first: string; last: string } | null {
  if (usefulLifeMonths <= 0) return null;
  const start = periodIndex(acquisitionMonth) + 1;
  return {
    first: formatPeriodIndex(start),
    last: formatPeriodIndex(start + usefulLifeMonths - 1),
  };
}

export function isPeriodEligible(
  periodMonth: string,
  acquisitionDate: Date,
  usefulLifeMonths: number,
): boolean {
  const acquisitionMonth = `${acquisitionDate.getUTCFullYear()}-${String(
    acquisitionDate.getUTCMonth() + 1,
  ).padStart(2, "0")}`;
  const window = depreciationWindow(acquisitionMonth, usefulLifeMonths);
  if (!window) return false;
  const idx = periodIndex(periodMonth);
  return idx >= periodIndex(window.first) && idx <= periodIndex(window.last);
}

/**
 * Amount to post for one period given the accumulated depreciation BEFORE
 * this period. Final period takes the remainder so the base is exact.
 */
export function periodDepreciationAmount(
  asset: {
    cost: Prisma.Decimal;
    salvageValue: Prisma.Decimal;
    usefulLifeMonths: number;
    accumulatedDepreciation: Prisma.Decimal;
  },
  monthly: Prisma.Decimal,
): Prisma.Decimal {
  const base = depreciableBase(asset.cost, asset.salvageValue);
  const remaining = base.minus(asset.accumulatedDepreciation);
  if (remaining.lte(0)) return new Prisma.Decimal(0);
  return remaining.lt(monthly) ? remaining : monthly;
}
