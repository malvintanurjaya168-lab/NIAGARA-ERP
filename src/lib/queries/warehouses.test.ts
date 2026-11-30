import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  getDefaultWarehouse,
  getWarehouseById,
  getWarehouseList,
  getWarehouseOptions,
  getWarehouseStats,
} from "@/lib/queries/warehouses";
import {
  branchRows,
  makeWarehouse,
  resetWarehouseRows,
  userBranchAccessRows,
} from "@/test-utils/fake-warehouses";
import { makeTestUser } from "@/test-utils/test-user";
import type { CurrentUser } from "@/lib/auth-guards";

vi.mock("@/lib/prisma", async () => {
  const { fakeWarehousePrisma } = await import("@/test-utils/fake-warehouses");
  return { prisma: fakeWarehousePrisma };
});

const WH_A = "00000000-0000-4000-8000-0000000000a1";
const WH_A2 = "00000000-0000-4000-8000-0000000000a2";
const WH_A3 = "00000000-0000-4000-8000-0000000000a3";
const WH_B = "00000000-0000-4000-8000-0000000000b1";

const OWNER_A = makeTestUser();

function makeBranchRow(id: string, companyId: string, status = "ACTIVE") {
  const now = new Date();
  return {
    id,
    companyId,
    code: id,
    name: `Cabang ${id}`,
    status,
    address: null,
    timezone: "Asia/Jakarta",
    createdAt: now,
    updatedAt: now,
  };
}

beforeEach(() => {
  resetWarehouseRows([
    makeWarehouse({
      id: WH_A,
      companyId: "co-a",
      code: "DEFAULT",
      name: "Gudang Utama",
      isDefault: true,
      productStockCount: 3,
    }),
    makeWarehouse({
      id: WH_A2,
      companyId: "co-a",
      code: "GUD-02",
      name: "Gudang Cabang",
      isActive: false,
    }),
    makeWarehouse({
      id: WH_A3,
      companyId: "co-a",
      code: "GUD-03",
      name: "Gudang Tiga",
      address: "Jl. Melati 5",
      branchId: "branch-cabang",
    }),
    makeWarehouse({
      id: WH_B,
      companyId: "co-b",
      code: "DEFAULT",
      name: "Gudang B",
      isDefault: true,
    }),
  ]);
  branchRows.push(
    makeBranchRow("branch-pusat", "co-a"),
    makeBranchRow("branch-cabang", "co-a"),
  );
});

describe("getWarehouseList", () => {
  it("returns only the company's warehouses ordered by default first", async () => {
    const result = await getWarehouseList({
      companyId: "co-a",
      user: OWNER_A,
    });
    expect(result.total).toBe(3);
    expect(result.items[0]?.id).toBe(WH_A);
    expect(result.items.map((item) => item.id)).not.toContain(WH_B);
  });

  it("filters by status", async () => {
    const active = await getWarehouseList({ companyId: "co-a",
      user: OWNER_A, status: "active" });
    expect(active.total).toBe(2);
    const inactive = await getWarehouseList({
      companyId: "co-a",
      user: OWNER_A,
      status: "inactive",
    });
    expect(inactive.total).toBe(1);
    expect(inactive.items[0]?.id).toBe(WH_A2);
  });

  it("searches code, name, and address", async () => {
    const byCode = await getWarehouseList({ companyId: "co-a",
      user: OWNER_A, q: "gud-03" });
    expect(byCode.items.map((item) => item.id)).toEqual([WH_A3]);
    const byAddress = await getWarehouseList({ companyId: "co-a",
      user: OWNER_A, q: "melati" });
    expect(byAddress.items.map((item) => item.id)).toEqual([WH_A3]);
  });

  it("paginates results", async () => {
    const page = await getWarehouseList({ companyId: "co-a",
      user: OWNER_A, page: 2, pageSize: 2 });
    expect(page.items).toHaveLength(1);
    expect(page.page).toBe(2);
  });
});

describe("getWarehouseStats", () => {
  it("counts total, active, and inactive warehouses", async () => {
    const stats = await getWarehouseStats("co-a", OWNER_A);
    expect(stats).toEqual({ total: 3, active: 2, inactive: 1 });
  });
});

describe("getWarehouseById", () => {
  it("returns warehouse detail within the company", async () => {
    const detail = await getWarehouseById("co-a", WH_A2, OWNER_A);
    expect(detail?.code).toBe("GUD-02");
  });

  it("returns null for another company's warehouse", async () => {
    expect(await getWarehouseById("co-a", WH_B, OWNER_A)).toBeNull();
  });
});

describe("getDefaultWarehouse / getWarehouseOptions", () => {
  it("returns the active default warehouse", async () => {
    const def = await getDefaultWarehouse("co-a", OWNER_A);
    expect(def?.id).toBe(WH_A);
  });

  it("returns only active warehouses as options", async () => {
    const options = await getWarehouseOptions("co-a", OWNER_A);
    expect(options.map((option) => option.id)).not.toContain(WH_A2);
    expect(options[0]?.isDefault).toBe(true);
  });
});

describe("branch scoping (Feature 20.3)", () => {
  const CASHIER_CABANG: CurrentUser = makeTestUser({
    id: "user-cab",
    role: "CASHIER",
    defaultBranchId: "branch-cabang",
    company: { ...makeTestUser().company, defaultBranchId: "branch-pusat" },
  });

  beforeEach(() => {
    userBranchAccessRows.push({
      companyId: "co-a",
      userId: "user-cab",
      branchId: "branch-cabang",
      createdAt: new Date(),
    });
  });

  it("non-OWNER sees only warehouses in member branches", async () => {
    const result = await getWarehouseList({
      companyId: "co-a",
      user: CASHIER_CABANG,
    });
    expect(result.items.map((item) => item.id)).toEqual([WH_A3]);
  });

  it("non-OWNER options and stats are branch-scoped", async () => {
    const options = await getWarehouseOptions("co-a", CASHIER_CABANG);
    expect(options.map((option) => option.id)).toEqual([WH_A3]);
    const stats = await getWarehouseStats("co-a", CASHIER_CABANG);
    expect(stats).toEqual({ total: 1, active: 1, inactive: 0 });
  });

  it("non-OWNER cannot read a warehouse outside membership", async () => {
    expect(await getWarehouseById("co-a", WH_A, CASHIER_CABANG)).toBeNull();
    expect(await getWarehouseById("co-a", WH_A3, CASHIER_CABANG)).not.toBeNull();
  });

  it("user with zero memberships sees nothing", async () => {
    const nobody = makeTestUser({ id: "user-none", role: "FINANCE" });
    const result = await getWarehouseList({
      companyId: "co-a",
      user: nobody,
    });
    expect(result.total).toBe(0);
    expect(result.items).toEqual([]);
  });
});
