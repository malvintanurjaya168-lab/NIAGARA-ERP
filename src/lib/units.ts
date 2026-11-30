import { Prisma } from "@/generated/prisma/client";

/**
 * Tiered-unit helpers. All authoritative inventory quantities are stored in
 * the product's BASE unit (products.unit). A ProductUnit row defines an
 * additional unit with `conversionFactor` = base units per 1 of that unit.
 *
 * Precision contract:
 * - Stock balances use Decimal(18,3) — converted base quantities must be
 *   exactly representable in 3 decimal places. `toBaseQuantity` returns null
 *   when the result would need more precision; callers must reject the input
 *   rather than silently rounding.
 * - Prices use IDR (2 decimals) with explicit ROUND_HALF_UP.
 */

export const BASE_QUANTITY_SCALE = 3;
const MAX_BASE_DECIMALS = 3;

const ZERO = new Prisma.Decimal(0);
const ONE = new Prisma.Decimal(1);

export interface UnitLike {
  id: string;
  unit: string;
  conversionFactor: Prisma.Decimal | number | string;
  sellingPriceOverride: Prisma.Decimal | number | string | null;
  isActive: boolean;
  sortOrder: number;
}

export interface ResolvedUnit {
  /** null = the implicit base unit (products.unit, factor 1). */
  unitId: string | null;
  label: string;
  factor: Prisma.Decimal;
  sellingPriceOverride: Prisma.Decimal | null;
}

/** Base unit option — always available, factor 1, no override. */
export function baseUnit(productUnit: string): ResolvedUnit {
  return {
    unitId: null,
    label: productUnit,
    factor: ONE,
    sellingPriceOverride: null,
  };
}

/**
 * Resolve a unit selection to its conversion data. `unitId` null/empty means
 * the base unit. Returns null when the unit does not exist, is inactive, or
 * does not belong to the product.
 */
export function resolveUnit(
  productUnit: string,
  units: readonly UnitLike[],
  unitId: string | null | undefined,
): ResolvedUnit | null {
  if (!unitId) return baseUnit(productUnit);
  const found = units.find((unit) => unit.id === unitId && unit.isActive);
  if (!found) return null;
  return {
    unitId: found.id,
    label: found.unit,
    factor: new Prisma.Decimal(found.conversionFactor),
    sellingPriceOverride:
      found.sellingPriceOverride === null
        ? null
        : new Prisma.Decimal(found.sellingPriceOverride),
  };
}

/**
 * Convert a quantity entered in `unit` to base units.
 * Returns null when the product would exceed 3-decimal precision — callers
 * must surface a validation error instead of writing a rounded value.
 */
export function toBaseQuantity(
  quantity: Prisma.Decimal | number | string,
  factor: Prisma.Decimal | number | string,
): Prisma.Decimal | null {
  const qty = new Prisma.Decimal(quantity);
  const factorDec = new Prisma.Decimal(factor);
  const base = qty.mul(factorDec);
  if (!isBaseQuantityPrecise(base)) return null;
  return base;
}

/** True when the value is exactly representable with <= 3 decimal places. */
export function isBaseQuantityPrecise(value: Prisma.Decimal): boolean {
  if (!value.isFinite()) return false;
  return value.decimalPlaces() <= MAX_BASE_DECIMALS;
}

/**
 * Convert a base-unit quantity back to a display quantity in `unit`.
 * May produce more than 3 decimals — display-only, never write the result.
 */
export function fromBaseQuantity(
  baseQuantity: Prisma.Decimal | number | string,
  factor: Prisma.Decimal | number | string,
): Prisma.Decimal {
  const base = new Prisma.Decimal(baseQuantity);
  const factorDec = new Prisma.Decimal(factor);
  if (factorDec.isZero()) return ZERO;
  return base.div(factorDec);
}

/**
 * Effective selling price per selected unit.
 * Override wins; otherwise base price x factor, rounded HALF_UP to 2 decimals
 * (IDR has no fractional currency in practice).
 */
export function effectiveSellingPrice(
  baseSellingPrice: Prisma.Decimal | number | string,
  factor: Prisma.Decimal | number | string,
  override: Prisma.Decimal | number | string | null | undefined,
): Prisma.Decimal {
  if (override !== null && override !== undefined) {
    return new Prisma.Decimal(override);
  }
  return new Prisma.Decimal(baseSellingPrice)
    .mul(new Prisma.Decimal(factor))
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/** Normalize a unit label for duplicate checks (case-insensitive). */
export function normalizeUnitLabel(unit: string): string {
  return unit.trim().toLowerCase();
}

/** Ordered list of sellable units: base first, then active units by sortOrder. */
export function orderedUnits<T extends UnitLike>(
  units: readonly T[],
): T[] {
  return [...units]
    .filter((unit) => unit.isActive)
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder || a.unit.localeCompare(b.unit),
    );
}
