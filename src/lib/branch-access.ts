import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { ActionError } from "@/lib/errors";
import type { CurrentUser } from "@/lib/auth-guards";

type Tx = Prisma.TransactionClient;

/**
 * Server-side branch authorization (Feature 20.2).
 *
 * Rules:
 * - OWNER reaches every branch of their own company implicitly.
 * - Other roles need explicit UserBranchAccess rows.
 * - A user's defaultBranchId must be a same-company branch; for non-OWNER it
 *   must also be one of their memberships.
 * - Reads may include INACTIVE branches (history); writes require ACTIVE.
 *
 * Nothing here trusts client-supplied company/user/branch ids — callers pass
 * the authenticated CurrentUser resolved from the session + database.
 */

export interface BranchInfo {
  id: string;
  code: string;
  name: string;
  status: string;
  timezone: string;
}

const BRANCH_SELECT = {
  id: true,
  code: true,
  name: true,
  status: true,
  timezone: true,
} as const;

/** All branches the user may access (OWNER: whole company; others: memberships). */
export async function allowedBranches(user: CurrentUser): Promise<BranchInfo[]> {
  if (user.role === "OWNER") {
    return prisma.branch.findMany({
      where: { companyId: user.companyId },
      orderBy: { code: "asc" },
      select: BRANCH_SELECT,
    });
  }
  const memberships = await prisma.userBranchAccess.findMany({
    where: { companyId: user.companyId, userId: user.id },
    select: { branchId: true },
  });
  if (memberships.length === 0) return [];
  return prisma.branch.findMany({
    where: {
      companyId: user.companyId,
      id: { in: memberships.map((m) => m.branchId) },
    },
    orderBy: { code: "asc" },
    select: BRANCH_SELECT,
  });
}

/** IDs only — the shape future query filters will consume. */
export async function getAllowedBranchIds(user: CurrentUser): Promise<string[]> {
  const branches = await allowedBranches(user);
  return branches.map((branch) => branch.id);
}

async function isMember(user: CurrentUser, branchId: string): Promise<boolean> {
  if (user.role === "OWNER") return true;
  const row = await prisma.userBranchAccess.findFirst({
    where: { companyId: user.companyId, userId: user.id, branchId },
    select: { branchId: true },
  });
  return row !== null;
}

async function loadBranch(user: CurrentUser, branchId: string): Promise<BranchInfo> {
  const branch = await prisma.branch.findFirst({
    where: { companyId: user.companyId, id: branchId },
    select: BRANCH_SELECT,
  });
  if (!branch) {
    throw new ActionError("Cabang tidak ditemukan.", "NOT_FOUND");
  }
  return branch;
}

/**
 * Validates access to a specific branch. `forWrite` additionally requires the
 * branch to be ACTIVE. INACTIVE branches remain readable for history.
 */
export async function requireBranchAccess(
  user: CurrentUser,
  branchId: string,
  options?: { forWrite?: boolean },
): Promise<BranchInfo> {
  const branch = await loadBranch(user, branchId);
  if (!(await isMember(user, branchId))) {
    throw new ActionError(
      "Anda tidak memiliki akses ke cabang ini.",
      "FORBIDDEN",
    );
  }
  if (options?.forWrite && branch.status !== "ACTIVE") {
    throw new ActionError(
      "Cabang tidak aktif — transaksi baru tidak diizinkan.",
      "BUSINESS",
    );
  }
  return branch;
}

/** Boolean variant for query/filter contexts. */
export async function canReadBranch(user: CurrentUser, branchId: string) {
  try {
    await requireBranchAccess(user, branchId);
    return true;
  } catch {
    return false;
  }
}

export async function canWriteBranch(user: CurrentUser, branchId: string) {
  try {
    await requireBranchAccess(user, branchId, { forWrite: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves the user's current operational branch.
 *
 * - OWNER: Company.defaultBranchId.
 * - Others: User.defaultBranchId, which must be a same-company membership.
 *
 * Fails closed on missing/foreign/inactive-for-write defaults. This is the
 * seam Feature 20.9 will extend with validated active-branch switching.
 */
export async function requireCurrentBranch(
  user: CurrentUser,
  options?: { forWrite?: boolean },
): Promise<BranchInfo> {
  const candidate =
    user.role === "OWNER"
      ? user.company.defaultBranchId
      : user.defaultBranchId;

  if (!candidate) {
    throw new ActionError(
      "Cabang default belum diatur untuk akun Anda.",
      "BUSINESS",
    );
  }
  return requireBranchAccess(user, candidate, options);
}

/**
 * Convenience bundle for future module integration:
 * `{ allowedIds, current }` where `current` is null when unresolved — callers
 * that need a hard failure should use requireCurrentBranch instead.
 */
export async function getBranchScope(user: CurrentUser) {
  const [allowed, current] = await Promise.all([
    getAllowedBranchIds(user),
    requireCurrentBranch(user).catch(() => null),
  ]);
  return { allowedIds: allowed, current };
}

/**
 * Warehouse IDs whose branch the user may read. OWNER gets every warehouse
 * in the company; other roles only warehouses in member branches.
 * Returns [] when the user has no branch access (fail closed).
 */
export async function getAllowedWarehouseIds(
  user: CurrentUser,
): Promise<string[]> {
  const branchIds = await getAllowedBranchIds(user);
  if (branchIds.length === 0) return [];
  const warehouses = await prisma.warehouse.findMany({
    where: { companyId: user.companyId, branchId: { in: branchIds } },
    select: { id: true },
  });
  return warehouses.map((warehouse) => warehouse.id);
}

/** Prisma `where` fragment scoping Warehouse queries to allowed branches. */
export async function warehouseBranchWhere(
  user: CurrentUser,
): Promise<{ branchId: { in: string[] } }> {
  return { branchId: { in: await getAllowedBranchIds(user) } };
}

/** Prisma `where` fragment scoping warehouse-linked tables (ProductStock,
 * StockMovement, StockTransfer, StockOpnameSession) via warehouseId. */
export async function warehouseIdScopeWhere(
  user: CurrentUser,
): Promise<{ warehouseId: { in: string[] } }> {
  return { warehouseId: { in: await getAllowedWarehouseIds(user) } };
}

/**
 * Transactional variant of membership resolution — used inside mutation
 * transactions so authorization and the write share one snapshot/lock scope.
 */
async function isMemberTx(tx: Tx, user: CurrentUser, branchId: string) {
  if (user.role === "OWNER") return true;
  const row = await tx.userBranchAccess.findFirst({
    where: { companyId: user.companyId, userId: user.id, branchId },
    select: { branchId: true },
  });
  return row !== null;
}

/**
 * Validates that `warehouseId` belongs to the user's company, sits in a
 * branch the user may access, and — for writes — that the branch is ACTIVE.
 * MUST be called inside the same transaction as the stock mutation so the
 * warehouse→branch resolution cannot go stale (TOCTOU-safe).
 *
 * Returns the resolved branch id for callers that need it.
 */
export async function assertWarehouseBranchAccess(
  tx: Tx,
  user: CurrentUser,
  warehouseId: string,
  options?: { forWrite?: boolean },
): Promise<string> {
  const warehouse = await tx.warehouse.findFirst({
    where: { companyId: user.companyId, id: warehouseId },
    select: { branchId: true },
  });
  if (!warehouse) {
    throw new ActionError("Gudang tidak ditemukan.", "NOT_FOUND");
  }
  const branch = await tx.branch.findFirst({
    where: { companyId: user.companyId, id: warehouse.branchId },
    select: { status: true },
  });
  if (!(await isMemberTx(tx, user, warehouse.branchId))) {
    throw new ActionError(
      "Anda tidak memiliki akses ke cabang gudang ini.",
      "FORBIDDEN",
    );
  }
  if (options?.forWrite && branch?.status !== "ACTIVE") {
    throw new ActionError(
      "Cabang gudang tidak aktif — transaksi baru tidak diizinkan.",
      "BUSINESS",
    );
  }
  return warehouse.branchId;
}
