import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  assignBranchAccessAction,
  removeBranchAccessAction,
  setUserDefaultBranchAction,
} from "@/lib/actions/branches";
import { updateUserAction } from "@/lib/actions/users";
import { requireActionUser } from "@/lib/auth-guards";
import {
  branchRows,
  resetInventoryRows,
  setFakeCompanyDefaultBranchId,
  userBranchAccessRows,
  userRows,
  type FakeBranchRow,
  type FakeUserRow,
} from "@/test-utils/fake-inventory";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/prisma", async () => {
  const { fakeInventoryPrisma } = await import("@/test-utils/fake-inventory");
  return { prisma: fakeInventoryPrisma };
});

vi.mock("@/lib/auth-guards", () => ({
  requireActionUser: vi.fn(),
  getCurrentUser: vi.fn(),
}));

const requireActionUserMock = vi.mocked(requireActionUser);

const OWNER = {
  id: "owner-1",
  companyId: "co-a",
  fullName: "Owner",
  email: "owner@a.test",
  role: "OWNER",
  isActive: true,
  defaultBranchId: "branch-pusat",
  company: { id: "co-a", name: "PT A", businessType: null, currency: "IDR", timezone: "Asia/Jakarta", fiscalYearStartMonth: 1, defaultBranchId: "branch-pusat" },
};

const BRANCH_A = "bbbbbbbb-0000-4000-8000-0000000000b1";
const BRANCH_B = "bbbbbbbb-0000-4000-8000-0000000000b2";
const BRANCH_OTHER = "bbbbbbbb-0000-4000-8000-0000000000b9";
const USER_STAFF = "cccccccc-0000-4000-8000-0000000000c1";
const USER_OWNER2 = "cccccccc-0000-4000-8000-0000000000c2";
const USER_OWNER3 = "cccccccc-0000-4000-8000-0000000000c3";

function makeBranch(id: string, companyId: string, code = "PUSAT"): FakeBranchRow {
  return {
    id, companyId, code, name: `Cabang ${code}`, status: "ACTIVE",
    address: null, timezone: "Asia/Jakarta",
    createdAt: new Date(), updatedAt: new Date(),
  };
}

function makeUserRow(overrides: Partial<FakeUserRow> & { id: string }): FakeUserRow {
  return {
    companyId: "co-a",
    fullName: "User",
    email: `${overrides.id}@a.test`,
    passwordHash: "x",
    role: "CASHIER",
    isActive: true,
    defaultBranchId: BRANCH_A,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function membershipForm(userId: string, branchId: string): FormData {
  return fd({ userId, branchId });
}

function updateForm(userId: string, role: string): FormData {
  return fd({
    userId,
    fullName: "User Diubah",
    email: "user@a.test",
    role,
    isActive: "true",
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  requireActionUserMock.mockResolvedValue(OWNER as never);
  resetInventoryRows();
  setFakeCompanyDefaultBranchId(BRANCH_A);
  branchRows.push(
    makeBranch(BRANCH_A, "co-a", "PUSAT"),
    makeBranch(BRANCH_B, "co-a", "CAB-02"),
    makeBranch(BRANCH_OTHER, "co-b", "PUSAT"),
  );
  userRows.push(
    makeUserRow({ id: USER_STAFF, role: "CASHIER", defaultBranchId: BRANCH_A }),
    makeUserRow({ id: USER_OWNER2, role: "OWNER", email: "owner2@a.test", defaultBranchId: BRANCH_A }),
    makeUserRow({ id: USER_OWNER3, role: "OWNER", email: "owner3@a.test", defaultBranchId: BRANCH_A }),
  );
  userBranchAccessRows.push({
    companyId: "co-a", userId: USER_STAFF, branchId: BRANCH_A, createdAt: new Date(),
  });
});

describe("assignBranchAccessAction", () => {
  it("assigns a same-company user to a same-company branch", async () => {
    const result = await assignBranchAccessAction(
      undefined, membershipForm(USER_STAFF, BRANCH_B),
    );
    expect(result.ok).toBe(true);
    expect(userBranchAccessRows).toHaveLength(2);
  });

  it("is idempotent on duplicate assignment", async () => {
    const result = await assignBranchAccessAction(
      undefined, membershipForm(USER_STAFF, BRANCH_A),
    );
    expect(result.ok).toBe(true);
    expect(userBranchAccessRows).toHaveLength(1);
  });

  it("rejects cross-company branch", async () => {
    const result = await assignBranchAccessAction(
      undefined, membershipForm(USER_STAFF, BRANCH_OTHER),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("NOT_FOUND");
  });

  it("rejects users without users.manage", async () => {
    requireActionUserMock.mockRejectedValue(
      Object.assign(new Error("forbidden"), { code: "FORBIDDEN" }),
    );
    // requireActionUser throws before the action body — it propagates.
    await expect(
      assignBranchAccessAction(undefined, membershipForm(USER_STAFF, BRANCH_B)),
    ).rejects.toThrow();
  });
});

describe("removeBranchAccessAction", () => {
  it("removes a non-default membership", async () => {
    userBranchAccessRows.push({
      companyId: "co-a", userId: USER_STAFF, branchId: BRANCH_B, createdAt: new Date(),
    });
    const result = await removeBranchAccessAction(
      undefined, membershipForm(USER_STAFF, BRANCH_B),
    );
    expect(result.ok).toBe(true);
    expect(userBranchAccessRows).toHaveLength(1);
  });

  it("refuses to remove the user's default branch membership", async () => {
    const result = await removeBranchAccessAction(
      undefined, membershipForm(USER_STAFF, BRANCH_A),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("BUSINESS");
    expect(userBranchAccessRows).toHaveLength(1);
  });

  it("denies cross-company membership removal", async () => {
    const result = await removeBranchAccessAction(
      undefined, membershipForm(USER_STAFF, BRANCH_OTHER),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("NOT_FOUND");
    expect(userBranchAccessRows).toHaveLength(1);
  });
});

describe("setUserDefaultBranchAction", () => {
  it("sets default branch for a member non-OWNER", async () => {
    userBranchAccessRows.push({
      companyId: "co-a", userId: USER_STAFF, branchId: BRANCH_B, createdAt: new Date(),
    });
    const result = await setUserDefaultBranchAction(
      undefined, membershipForm(USER_STAFF, BRANCH_B),
    );
    expect(result.ok).toBe(true);
    expect(userRows[0].defaultBranchId).toBe(BRANCH_B);
  });

  it("rejects a non-member branch as default for non-OWNER", async () => {
    const result = await setUserDefaultBranchAction(
      undefined, membershipForm(USER_STAFF, BRANCH_B),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("BUSINESS");
  });

  it("allows OWNER target any same-company branch without membership", async () => {
    const result = await setUserDefaultBranchAction(
      undefined, membershipForm(USER_OWNER2, BRANCH_B),
    );
    expect(result.ok).toBe(true);
    expect(userRows[1].defaultBranchId).toBe(BRANCH_B);
  });
});

describe("updateUserAction — role-change membership sync", () => {
  it("OWNER -> non-OWNER without membership gets PUSAT membership + valid default", async () => {
    const result = await updateUserAction(
      undefined, updateForm(USER_OWNER2, "MANAGER"),
    );
    expect(result.ok).toBe(true);
    const user = userRows.find((u) => u.id === USER_OWNER2)!;
    expect(user.role).toBe("MANAGER");
    expect(userBranchAccessRows.some(
      (m) => m.userId === USER_OWNER2 && m.branchId === BRANCH_A,
    )).toBe(true);
    expect(user.defaultBranchId).toBe(BRANCH_A);
  });

  it("OWNER -> non-OWNER with existing membership preserves it", async () => {
    userBranchAccessRows.push({
      companyId: "co-a", userId: USER_OWNER2, branchId: BRANCH_B, createdAt: new Date(),
    });
    userRows[1].defaultBranchId = BRANCH_B;
    const result = await updateUserAction(
      undefined, updateForm(USER_OWNER2, "FINANCE"),
    );
    expect(result.ok).toBe(true);
    expect(userRows[1].defaultBranchId).toBe(BRANCH_B);
    expect(userBranchAccessRows.filter((m) => m.userId === USER_OWNER2)).toHaveLength(1);
  });

  it("non-OWNER -> OWNER keeps memberships as history", async () => {
    const result = await updateUserAction(
      undefined, updateForm(USER_STAFF, "OWNER"),
    );
    expect(result.ok).toBe(true);
    expect(userRows[0].role).toBe("OWNER");
    expect(userBranchAccessRows.filter((m) => m.userId === USER_STAFF)).toHaveLength(1);
  });

  it("non-OWNER -> non-OWNER preserves membership and repairs invalid default", async () => {
    // defaultBranchId points at a branch the user is not a member of.
    userRows[0].defaultBranchId = BRANCH_B;
    const result = await updateUserAction(
      undefined, updateForm(USER_STAFF, "FINANCE"),
    );
    expect(result.ok).toBe(true);
    expect(userRows[0].role).toBe("FINANCE");
    expect(userRows[0].defaultBranchId).toBe(BRANCH_A);
    expect(userBranchAccessRows.filter((m) => m.userId === USER_STAFF)).toHaveLength(1);
  });
});
