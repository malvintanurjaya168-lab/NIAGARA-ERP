import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  getPartnerById,
  getPartnerList,
  getPartnerStats,
} from "@/lib/queries/partners";
import { makePartner, resetPartnerRows } from "@/test-utils/fake-partners";

vi.mock("@/lib/prisma", async () => {
  const { fakePartnerPrisma } = await import("@/test-utils/fake-partners");
  return { prisma: fakePartnerPrisma };
});

const P_A = "00000000-0000-4000-8000-0000000000a1";
const P_A2 = "00000000-0000-4000-8000-0000000000a2";
const P_A3 = "00000000-0000-4000-8000-0000000000a3";
const P_B = "00000000-0000-4000-8000-0000000000b1";

beforeEach(() => {
  resetPartnerRows([
    makePartner({
      id: P_A,
      companyId: "co-a",
      name: "Toko Berkah Jaya",
      code: "CUST-001",
      partnerType: "CUSTOMER",
      phone: "0811111111",
      email: "berkah@example.com",
    }),
    makePartner({
      id: P_A2,
      companyId: "co-a",
      name: "CV Sumber Makmur",
      code: "SUP-001",
      partnerType: "SUPPLIER",
      isActive: false,
    }),
    makePartner({
      id: P_A3,
      companyId: "co-a",
      name: "PT Mitra Ganda",
      partnerType: "BOTH",
    }),
    makePartner({
      id: P_B,
      companyId: "co-b",
      name: "PT Lawan",
      partnerType: "CUSTOMER",
    }),
  ]);
});

describe("getPartnerList", () => {
  it("returns only the company's partners", async () => {
    const result = await getPartnerList({ companyId: "co-a" });
    expect(result.total).toBe(3);
    expect(result.items.every((p) => p.name !== "PT Lawan")).toBe(true);
  });

  it("customer filter includes CUSTOMER and BOTH", async () => {
    const result = await getPartnerList({ companyId: "co-a", kind: "customer" });
    expect(result.total).toBe(2);
    expect(result.items.map((p) => p.name).sort()).toEqual([
      "PT Mitra Ganda",
      "Toko Berkah Jaya",
    ]);
  });

  it("supplier filter includes SUPPLIER and BOTH", async () => {
    const result = await getPartnerList({ companyId: "co-a", kind: "supplier" });
    expect(result.total).toBe(2);
    expect(result.items.map((p) => p.name).sort()).toEqual([
      "CV Sumber Makmur",
      "PT Mitra Ganda",
    ]);
  });

  it("status filter separates active and inactive", async () => {
    const active = await getPartnerList({ companyId: "co-a", status: "active" });
    const inactive = await getPartnerList({ companyId: "co-a", status: "inactive" });
    expect(active.total).toBe(2);
    expect(inactive.total).toBe(1);
    expect(inactive.items[0].name).toBe("CV Sumber Makmur");
  });

  it("searches name, code, phone, and email", async () => {
    const byName = await getPartnerList({ companyId: "co-a", q: "berkah" });
    expect(byName.total).toBe(1);
    const byCode = await getPartnerList({ companyId: "co-a", q: "SUP-001" });
    expect(byCode.total).toBe(1);
    const byPhone = await getPartnerList({ companyId: "co-a", q: "081111" });
    expect(byPhone.total).toBe(1);
    const byEmail = await getPartnerList({ companyId: "co-a", q: "berkah@example" });
    expect(byEmail.total).toBe(1);
  });

  it("paginates results", async () => {
    const result = await getPartnerList({ companyId: "co-a", page: 2, pageSize: 2 });
    expect(result.total).toBe(3);
    expect(result.items.length).toBe(1);
    expect(result.page).toBe(2);
  });
});

describe("getPartnerStats", () => {
  it("counts totals, customers, suppliers, and inactive", async () => {
    const stats = await getPartnerStats("co-a");
    expect(stats).toEqual({ total: 3, customers: 2, suppliers: 2, inactive: 1 });
  });

  it("does not leak other companies", async () => {
    const stats = await getPartnerStats("co-b");
    expect(stats.total).toBe(1);
  });
});

describe("getPartnerById", () => {
  it("returns partner detail for the owning company", async () => {
    const detail = await getPartnerById("co-a", P_A);
    expect(detail?.name).toBe("Toko Berkah Jaya");
    expect(detail?.notes).toBeNull();
    expect(detail?.createdAt).toBeTruthy();
  });

  it("returns null for another company's partner", async () => {
    expect(await getPartnerById("co-a", P_B)).toBeNull();
    expect(await getPartnerById("co-b", P_A)).toBeNull();
  });
});
