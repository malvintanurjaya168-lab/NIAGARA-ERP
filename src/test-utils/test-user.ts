import type { CurrentUser } from "@/lib/auth-guards";

/**
 * Shared CurrentUser fixture for query/unit tests. Defaults to an OWNER of
 * "co-a" whose company default branch is "branch-pusat".
 */
export function makeTestUser(
  overrides: Partial<CurrentUser> = {},
): CurrentUser {
  return {
    id: "user-owner",
    companyId: "co-a",
    fullName: "Owner Uji",
    email: "owner@a.test",
    role: "OWNER",
    isActive: true,
    defaultBranchId: "branch-pusat",
    company: {
      id: "co-a",
      name: "PT Uji",
      businessType: null,
      currency: "IDR",
      timezone: "Asia/Jakarta",
      fiscalYearStartMonth: 1,
      defaultBranchId: "branch-pusat",
    },
    ...overrides,
  };
}
