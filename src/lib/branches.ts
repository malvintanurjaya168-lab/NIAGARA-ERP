import { ActionError } from "@/lib/errors";
import type { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/lib/roles";

interface BranchTx {
  company: {
    findUnique(args: {
      where: { id: string };
      select?: Record<string, boolean>;
    }): Promise<{ defaultBranchId: string | null } | null>;
  };
}

/**
 * Resolves the company's designated default branch (PUSAT). Fails closed when
 * the company has no default branch — callers must never guess a branch.
 */
export async function requireDefaultBranchId(
  tx: BranchTx,
  companyId: string,
): Promise<string> {
  const company = await tx.company.findUnique({
    where: { id: companyId },
    select: { defaultBranchId: true },
  });
  if (!company?.defaultBranchId) {
    throw new ActionError(
      "Cabang default perusahaan belum diatur.",
      "BUSINESS",
    );
  }
  return company.defaultBranchId;
}

type Tx = Prisma.TransactionClient;

/**
 * Keeps branch membership consistent across a role change (Feature 20.2).
 * Runs inside the caller's transaction.
 *
 * - -> OWNER: implicit access; memberships are kept as historical rows and the
 *   default branch is repaired to the company default when missing.
 * - OWNER -> non-OWNER: guarantees >=1 membership (company default branch is
 *   assigned when none exist) and a valid member default branch.
 * - non-OWNER -> non-OWNER: memberships untouched; an invalid default branch
 *   is repaired to a member branch.
 *
 * Returns a short description of adjustments for audit, or null.
 */
export async function syncMembershipForRoleChange(
  tx: Tx,
  args: {
    companyId: string;
    userId: string;
    oldRole: Role;
    newRole: Role;
    currentDefaultBranchId: string | null;
  },
): Promise<string | null> {
  const { companyId, userId, oldRole, newRole } = args;
  if (oldRole === newRole) return null;

  const companyDefaultBranchId = await requireDefaultBranchId(tx, companyId);
  const notes: string[] = [];

  if (newRole === "OWNER") {
    if (!args.currentDefaultBranchId) {
      await tx.user.update({
        where: { id: userId },
        data: { defaultBranchId: companyDefaultBranchId },
      });
      notes.push("default branch disetel ke cabang pusat");
    }
    return notes.length ? notes.join("; ") : null;
  }

  // Target is a non-OWNER role: membership is mandatory.
  const memberships = await tx.userBranchAccess.findMany({
    where: { companyId, userId },
    select: { branchId: true },
    orderBy: { createdAt: "asc" },
  });
  const memberIds = new Set(memberships.map((m) => m.branchId));

  if (memberIds.size === 0) {
    await tx.userBranchAccess.create({
      data: { companyId, userId, branchId: companyDefaultBranchId },
    });
    memberIds.add(companyDefaultBranchId);
    notes.push("keanggotaan cabang pusat dibuat");
  }

  const current = args.currentDefaultBranchId;
  const valid = current !== null && memberIds.has(current);
  if (!valid) {
    const replacement = memberIds.has(companyDefaultBranchId)
      ? companyDefaultBranchId
      : memberships[0]?.branchId ?? companyDefaultBranchId;
    await tx.user.update({
      where: { id: userId },
      data: { defaultBranchId: replacement },
    });
    notes.push("cabang default diperbaiki ke cabang anggota");
  }

  return notes.length ? notes.join("; ") : null;
}
