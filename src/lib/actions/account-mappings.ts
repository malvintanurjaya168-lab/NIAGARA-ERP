"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth-guards";
import { auditActor, writeAuditLog } from "@/lib/audit";
import { ActionError, type ActionResult } from "@/lib/errors";
import {
  JOURNAL_ACCOUNT_PURPOSES,
  PURPOSE_ACCOUNT_TYPE,
  PURPOSE_LABELS,
} from "@/lib/journal";
import type { JournalAccountPurpose } from "@/generated/prisma/enums";

const mappingSchema = z.object({
  purpose: z.enum(JOURNAL_ACCOUNT_PURPOSES),
  accountId: z.string().uuid("Akun tidak valid."),
});

function handleActionError(error: unknown): ActionResult {
  if (error instanceof ActionError) {
    return { ok: false, error: error.message, code: error.code };
  }
  console.error("[account mapping action]", error);
  return { ok: false, error: "Terjadi kesalahan. Silakan coba lagi." };
}

/**
 * OWNER-only: maps a journal purpose to a specific account. The account must
 * belong to the same company, be active, postable, and have the expected
 * AccountType for the purpose.
 */
export async function upsertAccountMappingAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("accounts.manage");
    const parsed = mappingSchema.safeParse({
      purpose: formData.get("purpose"),
      accountId: formData.get("accountId"),
    });
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Data tidak valid.",
        code: "VALIDATION",
      };
    }

    const { purpose, accountId } = parsed.data;

    const account = await prisma.account.findFirst({
      where: { id: accountId, companyId: user.companyId },
      select: { id: true, isActive: true, isPostable: true, type: true, name: true, code: true },
    });
    if (!account) {
      throw new ActionError("Akun tidak ditemukan.", "NOT_FOUND");
    }
    if (!account.isActive || !account.isPostable) {
      throw new ActionError(
        "Akun harus aktif dan dapat diposting (postable).",
        "BUSINESS",
      );
    }
    const expectedType = PURPOSE_ACCOUNT_TYPE[purpose as JournalAccountPurpose];
    if (account.type !== expectedType) {
      throw new ActionError(
        `Akun ${account.code} ${account.name} bertipe ${account.type}, tetapi pemetaan "${PURPOSE_LABELS[purpose as JournalAccountPurpose]}" memerlukan tipe ${expectedType}.`,
        "BUSINESS",
      );
    }

    await prisma.$transaction(async (tx) => {
      const previous = await tx.accountMapping.findFirst({
        where: {
          companyId: user.companyId,
          purpose: purpose as JournalAccountPurpose,
        },
        select: { accountId: true },
      });

      await tx.accountMapping.upsert({
        where: {
          companyId_purpose: {
            companyId: user.companyId,
            purpose: purpose as JournalAccountPurpose,
          },
        },
        create: {
          companyId: user.companyId,
          purpose: purpose as JournalAccountPurpose,
          accountId,
        },
        update: { accountId },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: previous ? "UPDATE" : "CREATE",
        entityType: "AccountMapping",
        entityId: purpose,
        description: `Pemetaan akun "${PURPOSE_LABELS[purpose as JournalAccountPurpose]}" disimpan.`,
        before: previous ? { accountId: previous.accountId } : undefined,
        after: {
          purpose,
          accountId,
          accountLabel: `${account.code} ${account.name}`,
        },
      });
    });

    revalidatePath("/accounts");
    revalidatePath("/journals");
    return { ok: true, id: purpose, message: "Pemetaan akun disimpan." };
  } catch (error) {
    return handleActionError(error);
  }
}

/** OWNER-only: removes a journal account mapping. */
export async function deleteAccountMappingAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("accounts.manage");
    const parsed = z
      .enum(JOURNAL_ACCOUNT_PURPOSES)
      .safeParse(formData.get("purpose"));
    if (!parsed.success) {
      return { ok: false, error: "Tujuan pemetaan tidak valid.", code: "VALIDATION" };
    }

    await prisma.$transaction(async (tx) => {
      const previous = await tx.accountMapping.findFirst({
        where: {
          companyId: user.companyId,
          purpose: parsed.data as JournalAccountPurpose,
        },
        select: { accountId: true },
      });

      await tx.accountMapping.deleteMany({
        where: {
          companyId: user.companyId,
          purpose: parsed.data as JournalAccountPurpose,
        },
      });

      if (previous) {
        await writeAuditLog(tx, user.companyId, auditActor(user), {
          action: "DELETE",
          entityType: "AccountMapping",
          entityId: parsed.data,
          description: `Pemetaan akun "${PURPOSE_LABELS[parsed.data as JournalAccountPurpose]}" dihapus.`,
          before: { purpose: parsed.data, accountId: previous.accountId },
        });
      }
    });

    revalidatePath("/accounts");
    revalidatePath("/journals");
    return { ok: true, id: parsed.data, message: "Pemetaan akun dihapus." };
  } catch (error) {
    return handleActionError(error);
  }
}
