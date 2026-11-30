import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { applyStockDelta } from "@/lib/stock";
import { assertWarehouseBranchAccess } from "@/lib/branch-access";
import { getPosCatalog } from "@/lib/queries/pos";
import {
  branchRows,
  fakeInventoryPrisma,
  makeProduct,
  makeProductStock,
  makeWarehouse,
  resetInventoryRows,
} from "@/test-utils/fake-inventory";
import { makeTestUser } from "@/test-utils/test-user";
import type { CurrentUser } from "@/lib/auth-guards";

vi.mock("@/lib/prisma", async () => {
  const { fakeInventoryPrisma: fake } = await import(
    "@/test-utils/fake-inventory"
  );
  return { prisma: fake };
});

const CO = "co-a";
const WH_PUSAT = "wh-pusat";
const WH_CAB = "wh-cabang";
const WH_INACTIVE = "wh-inactive";
const WH_OTHER = "wh-other-co";
const P1 = "prod-1";

const OWNER = makeTestUser({ id: "user-owner", role: "OWNER" });
const CASHIER = makeTestUser({
  id: "user-cashier",
  role: "CASHIER",
  defaultBranchId: "branch-pusat",
});

function seed() {
  resetInventoryRows({
    warehouses: [
      makeWarehouse({
        id: WH_PUSAT,
        companyId: CO,
        code: "PUSAT",
        branchId: "branch-pusat",
      }),
      makeWarehouse({
        id: WH_CAB,
        companyId: CO,
        code: "CAB",
        branchId: "branch-cabang",
      }),
      makeWarehouse({
        id: WH_INACTIVE,
        companyId: CO,
        code: "INA",
        branchId: "branch-inactive",
      }),
      makeWarehouse({
        id: WH_OTHER,
        companyId: "co-b",
        code: "OTH",
        branchId: "branch-pusat",
      }),
    ],
    userBranchAccesses: [
      { companyId: CO, userId: "user-cashier", branchId: "branch-pusat" },
    ],
    products: [
      makeProduct({
        id: P1,
        companyId: CO,
        sku: "SKU-1",
        stockQuantity: new Prisma.Decimal(10),
      }),
    ],
    productStocks: [
      makeProductStock({
        id: "ps-1",
        companyId: CO,
        productId: P1,
        warehouseId: WH_PUSAT,
        quantity: new Prisma.Decimal(6),
      }),
      makeProductStock({
        id: "ps-2",
        companyId: CO,
        productId: P1,
        warehouseId: WH_CAB,
        quantity: new Prisma.Decimal(4),
      }),
    ],
  });
  // Auto-provisioned branches are ACTIVE; flip the dedicated one to INACTIVE.
  const inactive = branchRows.find(
    (row) => row.id === "branch-inactive" && row.companyId === CO,
  );
  if (inactive) inactive.status = "INACTIVE";
}

function delta(
  user: CurrentUser,
  warehouseId: string,
  amount = "1",
): Promise<{ previousQuantity: Prisma.Decimal; newQuantity: Prisma.Decimal }> {
  return fakeInventoryPrisma.$transaction((tx) =>
    applyStockDelta(tx as never, {
      companyId: CO,
      productId: P1,
      warehouseId,
      delta: new Prisma.Decimal(amount).neg(),
      actor: user,
    }),
  ) as Promise<{ previousQuantity: Prisma.Decimal; newQuantity: Prisma.Decimal }>;
}

describe("applyStockDelta branch enforcement", () => {
  beforeEach(seed);

  it("allows a member writing to an ACTIVE branch warehouse", async () => {
    const balance = await delta(CASHIER, WH_PUSAT);
    expect(Number(balance.newQuantity)).toBe(5);
  });

  it("rejects a non-member branch warehouse with FORBIDDEN", async () => {
    await expect(delta(CASHIER, WH_CAB)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("rejects writes to an INACTIVE branch with BUSINESS", async () => {
    // OWNER passes membership implicitly; the ACTIVE-branch write rule still applies.
    await expect(delta(OWNER, WH_INACTIVE)).rejects.toMatchObject({
      code: "BUSINESS",
    });
    // A non-member is denied earlier with FORBIDDEN.
    await expect(delta(CASHIER, WH_INACTIVE)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("rejects cross-company warehouse ids without leakage", async () => {
    await expect(delta(OWNER, WH_OTHER)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("OWNER can write any same-company ACTIVE branch", async () => {
    const balance = await delta(OWNER, WH_CAB);
    expect(Number(balance.newQuantity)).toBe(3);
  });
});

describe("assertWarehouseBranchAccess", () => {
  beforeEach(seed);

  it("resolves the branch id for an authorized write", async () => {
    const branchId = await fakeInventoryPrisma.$transaction((tx) =>
      assertWarehouseBranchAccess(tx as never, CASHIER, WH_PUSAT, {
        forWrite: true,
      }),
    );
    expect(branchId).toBe("branch-pusat");
  });

  it("read mode allows INACTIVE branch membership", async () => {
    const member = makeTestUser({
      id: "user-inactive",
      role: "MANAGER",
      defaultBranchId: "branch-inactive",
    });
    resetInventoryRows({
      warehouses: [
        makeWarehouse({
          id: WH_INACTIVE,
          companyId: CO,
          code: "INA",
          branchId: "branch-inactive",
        }),
      ],
      userBranchAccesses: [
        { companyId: CO, userId: "user-inactive", branchId: "branch-inactive" },
      ],
    });
    const inactive = branchRows.find(
      (row) => row.id === "branch-inactive" && row.companyId === CO,
    );
    if (inactive) inactive.status = "INACTIVE";
    await expect(
      fakeInventoryPrisma.$transaction((tx) =>
        assertWarehouseBranchAccess(tx as never, member, WH_INACTIVE),
      ),
    ).resolves.toBe("branch-inactive");
    // ...but the same member cannot WRITE to the inactive branch.
    await expect(
      fakeInventoryPrisma.$transaction((tx) =>
        assertWarehouseBranchAccess(tx as never, member, WH_INACTIVE, {
          forWrite: true,
        }),
      ),
    ).rejects.toMatchObject({ code: "BUSINESS" });
  });
});

describe("POS catalog branch scoping", () => {
  beforeEach(seed);

  it("returns empty catalog for a warehouse outside membership", async () => {
    const catalog = await getPosCatalog(CO, WH_CAB, CASHIER);
    expect(catalog).toEqual([]);
  });

  it("returns stock for an in-scope warehouse", async () => {
    const catalog = await getPosCatalog(CO, WH_PUSAT, CASHIER);
    expect(catalog.find((p) => p.id === P1)?.stockQuantity).toBe(6);
  });

  it("OWNER sees catalog across branches", async () => {
    const catalog = await getPosCatalog(CO, WH_CAB, OWNER);
    expect(catalog.find((p) => p.id === P1)?.stockQuantity).toBe(4);
  });
});
