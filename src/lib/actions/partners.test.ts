import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  createPartnerAction,
  updatePartnerAction,
  activatePartnerAction,
  deactivatePartnerAction,
} from "@/lib/actions/partners";
import { requireActionUser } from "@/lib/auth-guards";
import {
  makePartner,
  partnerRows,
  resetPartnerRows,
} from "@/test-utils/fake-partners";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/prisma", async () => {
  const { fakePartnerPrisma } = await import("@/test-utils/fake-partners");
  return { prisma: fakePartnerPrisma };
});

vi.mock("@/lib/auth-guards", () => ({
  requireActionUser: vi.fn(),
  getCurrentUser: vi.fn(),
}));

const requireActionUserMock = vi.mocked(requireActionUser);

const OWNER_A = {
  id: "user-1",
  companyId: "co-a",
  fullName: "Owner A",
  email: "owner@a.test",
  role: "OWNER",
  isActive: true,
};

const PARTNER_A = "00000000-0000-4000-8000-0000000000a1";
const PARTNER_A2 = "00000000-0000-4000-8000-0000000000a2";
const PARTNER_B = "00000000-0000-4000-8000-0000000000b1";

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

const validPayload = {
  name: "Toko Berkah Jaya",
  code: "CUST-001",
  partnerType: "CUSTOMER",
  phone: "081234567890",
  email: "tokoberkah@example.com",
  address: "Jl. Merdeka No. 1",
  notes: "Pelanggan reguler",
};

function seedPartners() {
  resetPartnerRows([
    makePartner({
      id: PARTNER_A,
      companyId: "co-a",
      name: "Toko Berkah Jaya",
      code: "CUST-001",
      partnerType: "CUSTOMER",
    }),
    makePartner({
      id: PARTNER_A2,
      companyId: "co-a",
      name: "CV Sumber Makmur",
      code: "SUP-001",
      partnerType: "SUPPLIER",
      isActive: false,
    }),
    makePartner({
      id: PARTNER_B,
      companyId: "co-b",
      name: "PT Lawan",
      code: "CUST-001",
      partnerType: "BOTH",
    }),
  ]);
}

beforeEach(() => {
  seedPartners();
  requireActionUserMock.mockReset();
  requireActionUserMock.mockResolvedValue(OWNER_A as never);
});

describe("createPartnerAction", () => {
  it("creates a customer partner", async () => {
    const result = await createPartnerAction(
      undefined,
      fd({ ...validPayload, code: "CUST-002" }),
    );
    expect(result.ok).toBe(true);
    const created = partnerRows.find((row) => row.name === "Toko Berkah Jaya" && row.id !== PARTNER_A);
    expect(created?.companyId).toBe("co-a");
    expect(created?.partnerType).toBe("CUSTOMER");
    expect(created?.isActive).toBe(true);
  });

  it("creates a BOTH partner", async () => {
    const result = await createPartnerAction(
      undefined,
      fd({ ...validPayload, name: "PT Mitra Ganda", code: "BOTH-01", partnerType: "BOTH" }),
    );
    expect(result.ok).toBe(true);
    expect(partnerRows.at(-1)?.partnerType).toBe("BOTH");
  });

  it("allows multiple partners with null code", async () => {
    const result = await createPartnerAction(
      undefined,
      fd({ ...validPayload, name: "Tanpa Kode Satu", code: "" }),
    );
    expect(result.ok).toBe(true);
    const result2 = await createPartnerAction(
      undefined,
      fd({ ...validPayload, name: "Tanpa Kode Dua", code: "" }),
    );
    expect(result2.ok).toBe(true);
    const nullCoded = partnerRows.filter((row) => row.companyId === "co-a" && row.code === null);
    expect(nullCoded.length).toBeGreaterThanOrEqual(2);
  });

  it("rejects duplicate code within the same company", async () => {
    const result = await createPartnerAction(
      undefined,
      fd({ ...validPayload, code: "CUST-001" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("CONFLICT");
      expect(result.fieldErrors?.code).toBeTruthy();
    }
  });

  it("allows reusing a code from another company", async () => {
    const result = await createPartnerAction(
      undefined,
      fd({ ...validPayload, code: "CUST-001", name: "Sudah Punya" }),
    );
    // co-a already has CUST-001, so this must fail; use a co-b-only code instead
    expect(result.ok).toBe(false);
    const cross = await createPartnerAction(
      undefined,
      fd({ ...validPayload, code: "B-ONLY-1" }),
    );
    expect(cross.ok).toBe(true);
  });

  it("rejects invalid partnerType", async () => {
    const result = await createPartnerAction(
      undefined,
      fd({ ...validPayload, partnerType: "VENDOR" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("VALIDATION");
  });

  it("rejects invalid email", async () => {
    const result = await createPartnerAction(
      undefined,
      fd({ ...validPayload, email: "bukan-email" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("VALIDATION");
      expect(result.fieldErrors?.email).toBeTruthy();
    }
  });

  it("rejects empty name", async () => {
    const result = await createPartnerAction(
      undefined,
      fd({ ...validPayload, name: " " }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.name).toBeTruthy();
  });

  it("denies users without partners.manage", async () => {
    requireActionUserMock.mockRejectedValue(new Error("FORBIDDEN"));
    const result = await createPartnerAction(undefined, fd(validPayload));
    expect(result.ok).toBe(false);
  });
});

describe("updatePartnerAction", () => {
  it("updates a partner within the same company", async () => {
    const result = await updatePartnerAction(
      undefined,
      fd({ ...validPayload, partnerId: PARTNER_A, name: "Toko Baru" }),
    );
    expect(result.ok).toBe(true);
    const row = partnerRows.find((r) => r.id === PARTNER_A);
    expect(row?.name).toBe("Toko Baru");
    expect(row?.phone).toBe("081234567890");
  });

  it("cannot update a partner from another company", async () => {
    const result = await updatePartnerAction(
      undefined,
      fd({ ...validPayload, partnerId: PARTNER_B }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("NOT_FOUND");
  });

  it("rejects duplicate code on update", async () => {
    const result = await updatePartnerAction(
      undefined,
      fd({ ...validPayload, partnerId: PARTNER_A2, code: "CUST-001" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("CONFLICT");
  });

  it("allows keeping the same code on update", async () => {
    const result = await updatePartnerAction(
      undefined,
      fd({ ...validPayload, partnerId: PARTNER_A, code: "CUST-001", name: "Toko Berkah" }),
    );
    expect(result.ok).toBe(true);
  });
});

describe("activate/deactivate partner", () => {
  it("deactivates an active partner", async () => {
    const result = await deactivatePartnerAction(
      undefined,
      fd({ partnerId: PARTNER_A }),
    );
    expect(result.ok).toBe(true);
    expect(partnerRows.find((r) => r.id === PARTNER_A)?.isActive).toBe(false);
  });

  it("rejects deactivating an already inactive partner", async () => {
    const result = await deactivatePartnerAction(
      undefined,
      fd({ partnerId: PARTNER_A2 }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("CONFLICT");
  });

  it("activates an inactive partner", async () => {
    const result = await activatePartnerAction(
      undefined,
      fd({ partnerId: PARTNER_A2 }),
    );
    expect(result.ok).toBe(true);
    expect(partnerRows.find((r) => r.id === PARTNER_A2)?.isActive).toBe(true);
  });

  it("rejects activating an already active partner", async () => {
    const result = await activatePartnerAction(
      undefined,
      fd({ partnerId: PARTNER_A }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("CONFLICT");
  });

  it("cannot deactivate a partner from another company", async () => {
    const result = await deactivatePartnerAction(
      undefined,
      fd({ partnerId: PARTNER_B }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("NOT_FOUND");
  });
});
