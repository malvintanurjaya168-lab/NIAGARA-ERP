import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  effectiveSellingPrice,
  fromBaseQuantity,
  isBaseQuantityPrecise,
  normalizeUnitLabel,
  resolveUnit,
  toBaseQuantity,
  type UnitLike,
} from "@/lib/units";

function unit(overrides: Partial<UnitLike> & { id: string }): UnitLike {
  return {
    unit: "pak",
    conversionFactor: new Prisma.Decimal(6),
    sellingPriceOverride: null,
    isActive: true,
    sortOrder: 0,
    ...overrides,
  };
}

describe("toBaseQuantity", () => {
  it("converts base-unit quantity (factor 1)", () => {
    expect(toBaseQuantity(3, 1)?.toString()).toBe("3");
  });

  it("converts alternate-unit quantity", () => {
    expect(toBaseQuantity(2, 6)?.toString()).toBe("12");
  });

  it("supports fractional conversion factors", () => {
    expect(toBaseQuantity(2, "0.5")?.toString()).toBe("1");
  });

  it("rejects results needing more than 3 decimals", () => {
    expect(toBaseQuantity(1, "0.3333")).toBeNull();
    expect(toBaseQuantity(1, "1.2345")).toBeNull();
  });

  it("accepts results exactly representable in 3 decimals", () => {
    expect(toBaseQuantity("0.001", 1)?.toString()).toBe("0.001");
    expect(toBaseQuantity(1, "0.125")?.toString()).toBe("0.125");
  });
});

describe("isBaseQuantityPrecise", () => {
  it("checks decimal places", () => {
    expect(isBaseQuantityPrecise(new Prisma.Decimal("1.234"))).toBe(true);
    expect(isBaseQuantityPrecise(new Prisma.Decimal("1.2345"))).toBe(false);
    expect(isBaseQuantityPrecise(new Prisma.Decimal("12"))).toBe(true);
  });
});

describe("fromBaseQuantity", () => {
  it("converts base quantity back to unit quantity", () => {
    expect(fromBaseQuantity(12, 6).toString()).toBe("2");
  });

  it("returns zero for zero factor", () => {
    expect(fromBaseQuantity(12, 0).toString()).toBe("0");
  });
});

describe("resolveUnit", () => {
  const units = [
    unit({ id: "u-pak", unit: "pak", conversionFactor: new Prisma.Decimal(6) }),
    unit({
      id: "u-karton",
      unit: "karton",
      conversionFactor: new Prisma.Decimal(24),
      isActive: false,
    }),
  ];

  it("returns the implicit base unit for empty unitId", () => {
    const resolved = resolveUnit("pcs", units, null);
    expect(resolved?.label).toBe("pcs");
    expect(resolved?.factor.toString()).toBe("1");
    expect(resolved?.unitId).toBeNull();
  });

  it("resolves an active alternate unit", () => {
    const resolved = resolveUnit("pcs", units, "u-pak");
    expect(resolved?.label).toBe("pak");
    expect(resolved?.factor.toString()).toBe("6");
  });

  it("rejects unknown and inactive units", () => {
    expect(resolveUnit("pcs", units, "missing")).toBeNull();
    expect(resolveUnit("pcs", units, "u-karton")).toBeNull();
  });
});

describe("effectiveSellingPrice", () => {
  it("uses the override when present", () => {
    expect(
      effectiveSellingPrice(1500, 6, new Prisma.Decimal(8000)).toString(),
    ).toBe("8000");
  });

  it("computes base price x factor with HALF_UP rounding", () => {
    expect(effectiveSellingPrice(1000, 6, null).toFixed(2)).toBe("6000.00");
    expect(effectiveSellingPrice("333.335", 1, null).toString()).toBe("333.34");
    expect(effectiveSellingPrice("333.334", 1, null).toString()).toBe("333.33");
  });
});

describe("normalizeUnitLabel", () => {
  it("trims and lowercases", () => {
    expect(normalizeUnitLabel("  Karton ")).toBe("karton");
    expect(normalizeUnitLabel("PCS")).toBe("pcs");
  });
});
