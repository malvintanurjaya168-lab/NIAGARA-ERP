import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  allowedBranches,
  canReadBranch,
  canWriteBranch,
  getAllowedBranchIds,
  requireBranchAccess,
  requireCurrentBranch,
} from "@/lib/branch-access";
import type { CurrentUser } from "@/lib/auth-guards";
import {
  branchRows,
  resetInventoryRows,
  setFakeCompanyDefaultBranchId,
  userBranchAccessRows,
  type FakeBranchRow,
} from "@/test-utils/fake-inventory";

vi.mock("@/lib/prisma", async () => {
  const { fakeInventoryPrisma } = await import("@/test-utils/fake-inventory");
  return { prisma: fakeInventoryPrisma };
});

const BRANCH_A = "bbbbbbbb-0000-4000-8000-0000000000b1";
const BRANCH_B = "bbbbbbbb-0000-4000-8000-0000000000b2";
const BRANCH_B_INACTIVE = "bbbbbbbb-0000-4000-8000-0000000000b3";
const BRANCH_OTHER_CO = "bbbbbbbb-0000-4000-8000-0000000000b9";

function makeBranch(
  overrides: Partial<FakeBranchRow> & { id: string; companyId: string },
): FakeBranchRow {
  return {
    code: overrides.id,
    name: `Cabang ${overrides.id}`,
    status: "ACTIVE",
    address: null,
    timezone: "Asia/Jakarta",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeUser(overrides: Partial<CurrentUser> = {}): CurrentUser {
  return {
    id: "user-1",
    companyId: "co-a",
    fullName: "User",
    email: "u@a.test",
    role: "CASHIER",
    isActive: true,
    defaultBranchId: BRANCH_A,
    company: {
      id: "co-a",
      name: "PT A",
      businessType: null,
      currency: "IDR",
      timezone: "Asia/Jakarta",
      fiscalYearStartMonth: 1,
      defaultBranchId: BRANCH_A,
    },
    ...overrides,
  };
}

beforeEach(() => {
  resetInventoryRows();
  setFakeCompanyDefaultBranchId(BRANCH_A);
  branchRows.push(
    makeBranch({ id: BRANCH_A, companyId: "co-a", code: "PUSAT" }),
    makeBranch({ id: BRANCH_B, companyId: "co-a", code: "CAB-02" }),
    makeBranch({ id: BRANCH_B_INACTIVE, companyId: "co-a", code: "CAB-03", status: "INACTIVE" }),
    makeBranch({ id: BRANCH_OTHER_CO, companyId: "co-b", code: "PUSAT" }),
  );
});

describe("allowedBranches / getAllowedBranchIds", () => {
  it("OWNER gets every same-company branch, never another company's", async () => {
    const owner = makeUser({ role: "OWNER", id: "owner-1" });
    const branches = await allowedBranches(owner);
    expect(branches.map((b) => b.id).sort()).toEqual(
      [BRANCH_A, BRANCH_B, BRANCH_B_INACTIVE].sort(),
    );
    expect(await getAllowedBranchIds(owner)).not.toContain(BRANCH_OTHER_CO);
  });

  it("non-OWNER gets only explicit memberships", async () => {
    userBranchAccessRows.push(
      { companyId: "co-a", userId: "user-1", branchId: BRANCH_B, createdAt: new Date() },
    );
    const user = makeUser();
    expect(await getAllowedBranchIds(user)).toEqual([BRANCH_B]);
  });

  it("zero memberships means no branch access", async () => {
    expect(await allowedBranches(makeUser())).toEqual([]);
  });
});

describe("requireBranchAccess", () => {
  it("OWNER can access any same-company branch but not another company's", async () => {
    const owner = makeUser({ role: "OWNER", id: "owner-1" });
    await expect(requireBranchAccess(owner, BRANCH_B)).resolves.toMatchObject({ id: BRANCH_B });
    await expect(requireBranchAccess(owner, BRANCH_OTHER_CO)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("non-member non-OWNER is denied", async () => {
    await expect(requireBranchAccess(makeUser(), BRANCH_B)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("member non-OWNER passes; inactive branch reads OK but writes rejected", async () => {
    userBranchAccessRows.push(
      { companyId: "co-a", userId: "user-1", branchId: BRANCH_B_INACTIVE, createdAt: new Date() },
    );
    const user = makeUser({ defaultBranchId: BRANCH_B_INACTIVE });
    await expect(requireBranchAccess(user, BRANCH_B_INACTIVE)).resolves.toBeTruthy();
    await expect(canReadBranch(user, BRANCH_B_INACTIVE)).resolves.toBe(true);
    await expect(canWriteBranch(user, BRANCH_B_INACTIVE)).resolves.toBe(false);
    await expect(
      requireBranchAccess(user, BRANCH_B_INACTIVE, { forWrite: true }),
    ).rejects.toMatchObject({ code: "BUSINESS" });
  });
});

describe("requireCurrentBranch", () => {
  it("OWNER resolves the company default branch", async () => {
    const owner = makeUser({ role: "OWNER", id: "owner-1", defaultBranchId: null });
    const branch = await requireCurrentBranch(owner);
    expect(branch.id).toBe(BRANCH_A);
  });

  it("non-OWNER resolves their own default branch when member", async () => {
    userBranchAccessRows.push(
      { companyId: "co-a", userId: "user-1", branchId: BRANCH_A, createdAt: new Date() },
    );
    const branch = await requireCurrentBranch(makeUser());
    expect(branch.id).toBe(BRANCH_A);
  });

  it("non-OWNER default that is not a membership fails closed", async () => {
    userBranchAccessRows.push(
      { companyId: "co-a", userId: "user-1", branchId: BRANCH_B, createdAt: new Date() },
    );
    await expect(requireCurrentBranch(makeUser())).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("missing default branch fails closed", async () => {
    const owner = makeUser({ role: "OWNER", id: "owner-1", defaultBranchId: null });
    owner.company.defaultBranchId = null;
    setFakeCompanyDefaultBranchId(null);
    await expect(requireCurrentBranch(owner)).rejects.toMatchObject({ code: "BUSINESS" });
  });
});
