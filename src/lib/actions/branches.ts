"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth-guards";
import { ActionError, type ActionResult } from "@/lib/errors";
import { auditActor, writeAuditLog } from "@/lib/audit";

const uuid = z.string().uuid();

const membershipSchema = z.object({
  userId: uuid,
  branchId: uuid,
});

function parseForm<T extends z.ZodTypeAny>(schema: T, formData: FormData) {
  return schema.parse(
    Object.fromEntries([...formData.entries()].map(([k, v]) => [k, v])),
  );
}

function validationError(_error: z.ZodError): ActionResult {
  return {
    ok: false,
    error: "Periksa kembali data yang Anda masukkan.",
    code: "VALIDATION",
  };
}

function handleActionError(error: unknown): ActionResult {
  if (error instanceof ActionError) {
    return { ok: false, error: error.message, code: error.code };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return {
        ok: false,
        error: "Keanggotaan cabang tersebut sudah ada.",
        code: "CONFLICT",
      };
    }
    if (error.code === "P2025") {
      return { ok: false, error: "Data tidak ditemukan.", code: "NOT_FOUND" };
    }
  }
  console.error("[branches action]", error);
  return {
    ok: false,
    error: "Terjadi kesalahan pada server. Silakan coba lagi.",
    code: "BUSINESS",
  };
}

async function loadTargets(actorCompanyId: string, userId: string, branchId: string) {
  const [targetUser, branch] = await Promise.all([
    prisma.user.findFirst({
      where: { id: userId, companyId: actorCompanyId },
      select: { id: true, fullName: true, role: true, defaultBranchId: true },
    }),
    prisma.branch.findFirst({
      where: { id: branchId, companyId: actorCompanyId },
      select: { id: true, code: true, name: true, status: true },
    }),
  ]);
  if (!targetUser) throw new ActionError("Pengguna tidak ditemukan.", "NOT_FOUND");
  if (!branch) throw new ActionError("Cabang tidak ditemukan.", "NOT_FOUND");
  return { targetUser, branch };
}

// OWNER-only in practice: "users.manage" is granted solely to OWNER.
export async function assignBranchAccessAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const actor = await requireActionUser("users.manage");
  let input;
  try {
    input = parseForm(membershipSchema, formData);
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    const { targetUser, branch } = await loadTargets(
      actor.companyId,
      input.userId,
      input.branchId,
    );

    const existing = await prisma.userBranchAccess.findFirst({
      where: {
        companyId: actor.companyId,
        userId: targetUser.id,
        branchId: branch.id,
      },
      select: { branchId: true },
    });
    if (existing) {
      return {
        ok: true,
        message: `"${targetUser.fullName}" sudah menjadi anggota ${branch.code}.`,
      };
    }

    await prisma.$transaction(async (tx) => {
      await tx.userBranchAccess.create({
        data: {
          companyId: actor.companyId,
          userId: targetUser.id,
          branchId: branch.id,
        },
      });
      await writeAuditLog(tx, actor.companyId, auditActor(actor), {
        action: "CREATE",
        entityType: "UserBranchAccess",
        entityId: `${targetUser.id}:${branch.id}`,
        description: `"${targetUser.fullName}" diberikan akses cabang ${branch.code} (${branch.name}).`,
        after: { userId: targetUser.id, branchId: branch.id, branchCode: branch.code },
      });
    });

    revalidatePath("/users");
    return {
      ok: true,
      message: `"${targetUser.fullName}" ditambahkan ke cabang ${branch.code}.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function removeBranchAccessAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const actor = await requireActionUser("users.manage");
  let input;
  try {
    input = parseForm(membershipSchema, formData);
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    const { targetUser, branch } = await loadTargets(
      actor.companyId,
      input.userId,
      input.branchId,
    );

    if (targetUser.defaultBranchId === branch.id) {
      throw new ActionError(
        "Cabang ini masih menjadi cabang default pengguna. Ubah cabang default terlebih dahulu.",
        "BUSINESS",
      );
    }

    const membership = await prisma.userBranchAccess.findFirst({
      where: {
        companyId: actor.companyId,
        userId: targetUser.id,
        branchId: branch.id,
      },
      select: { branchId: true },
    });
    if (!membership) {
      throw new ActionError("Keanggotaan cabang tidak ditemukan.", "NOT_FOUND");
    }

    if (targetUser.role !== "OWNER") {
      const remaining = await prisma.userBranchAccess.count({
        where: {
          companyId: actor.companyId,
          userId: targetUser.id,
          NOT: { branchId: branch.id },
        },
      });
      if (remaining === 0) {
        throw new ActionError(
          "Pengguna non-OWNER harus memiliki minimal satu keanggotaan cabang.",
          "BUSINESS",
        );
      }
    }

    await prisma.$transaction(async (tx) => {
      const removed = await tx.userBranchAccess.deleteMany({
        where: {
          companyId: actor.companyId,
          userId: targetUser.id,
          branchId: branch.id,
        },
      });
      if (removed.count !== 1) {
        throw new ActionError("Keanggotaan cabang tidak ditemukan.", "NOT_FOUND");
      }
      await writeAuditLog(tx, actor.companyId, auditActor(actor), {
        action: "DELETE",
        entityType: "UserBranchAccess",
        entityId: `${targetUser.id}:${branch.id}`,
        description: `Akses cabang ${branch.code} dicabut dari "${targetUser.fullName}".`,
        before: { userId: targetUser.id, branchId: branch.id, branchCode: branch.code },
      });
    });

    revalidatePath("/users");
    return {
      ok: true,
      message: `Akses cabang ${branch.code} dicabut dari "${targetUser.fullName}".`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function setUserDefaultBranchAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const actor = await requireActionUser("users.manage");
  let input;
  try {
    input = parseForm(membershipSchema, formData);
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    const { targetUser, branch } = await loadTargets(
      actor.companyId,
      input.userId,
      input.branchId,
    );

    if (targetUser.role !== "OWNER") {
      const membership = await prisma.userBranchAccess.findFirst({
        where: {
          companyId: actor.companyId,
          userId: targetUser.id,
          branchId: branch.id,
        },
        select: { branchId: true },
      });
      if (!membership) {
        throw new ActionError(
          "Cabang default non-OWNER harus merupakan cabang anggota.",
          "BUSINESS",
        );
      }
    }

    if (targetUser.defaultBranchId === branch.id) {
      return { ok: true, message: "Cabang default sudah sesuai." };
    }

    const before = targetUser.defaultBranchId;
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: targetUser.id },
        data: { defaultBranchId: branch.id },
      });
      await writeAuditLog(tx, actor.companyId, auditActor(actor), {
        action: "UPDATE",
        entityType: "User",
        entityId: targetUser.id,
        description: `Cabang default "${targetUser.fullName}" diubah ke ${branch.code}.`,
        before: { defaultBranchId: before },
        after: { defaultBranchId: branch.id, branchCode: branch.code },
      });
    });

    revalidatePath("/users");
    return {
      ok: true,
      message: `Cabang default "${targetUser.fullName}" diubah ke ${branch.code}.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}
