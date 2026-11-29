"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth-guards";
import { ActionError, type ActionResult } from "@/lib/errors";
import { auditActor, writeAuditLog } from "@/lib/audit";
import {
  CALK_SECTION_KEYS,
  isValidStatementLine,
  statementLineDef,
} from "@/lib/financial-statements";

const uuid = z.string().uuid();

const mappingEntrySchema = z.object({
  accountId: uuid,
  statementLine: z.string(),
});

const mappingsSchema = z.object({
  mappings: z.array(mappingEntrySchema).max(2000),
});

const noteSchema = z.object({
  sectionKey: z.string(),
  title: z.string().trim().min(1).max(200),
  content: z.string().max(20000),
});

function validationError(): ActionResult {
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
        error: "Data dengan nilai unik tersebut sudah ada.",
        code: "CONFLICT",
      };
    }
    if (error.code === "P2025") {
      return { ok: false, error: "Data tidak ditemukan.", code: "NOT_FOUND" };
    }
  }
  console.error("[financial-statements action]", error);
  return {
    ok: false,
    error: "Terjadi kesalahan pada server. Silakan coba lagi.",
    code: "BUSINESS",
  };
}

function parseMappingsJson(raw: unknown): unknown {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Bulk-updates the account → statement-line mapping. Each entry must
 * reference a same-company account whose AccountType is compatible with the
 * chosen statement line. Unknown lines and incompatible types are rejected.
 */
export async function saveFinancialMappingsAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof mappingsSchema>;
  try {
    const raw = parseMappingsJson(formData.get("mappings"));
    if (raw === null) {
      return { ok: false, error: "Format pemetaan tidak valid.", code: "VALIDATION" };
    }
    parsed = mappingsSchema.parse({ mappings: raw });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError();
    throw error;
  }

  try {
    const user = await requireActionUser("financialMapping.manage");

    // De-duplicate by accountId (last wins) before validating.
    const byAccount = new Map<string, string>();
    for (const entry of parsed.mappings) {
      if (!isValidStatementLine(entry.statementLine)) {
        throw new ActionError(
          `Kategori laporan tidak dikenal: ${entry.statementLine}.`,
          "VALIDATION",
        );
      }
      byAccount.set(entry.accountId, entry.statementLine);
    }

    await prisma.$transaction(async (tx) => {
      const accountIds = [...byAccount.keys()];
      const accounts = await tx.account.findMany({
        where: { companyId: user.companyId, id: { in: accountIds } },
        select: { id: true, type: true, code: true, name: true },
      });
      const accountMap = new Map(accounts.map((a) => [a.id, a]));

      for (const [accountId, line] of byAccount) {
        const account = accountMap.get(accountId);
        if (!account) {
          throw new ActionError("Akun tidak ditemukan.", "NOT_FOUND");
        }
        const def = statementLineDef(line)!;
        if (!def.allowedTypes.includes(account.type as never)) {
          throw new ActionError(
            `Akun ${account.code} (${account.name}) bertipe ${account.type} tidak dapat dipetakan ke "${def.label}".`,
            "VALIDATION",
          );
        }
      }

      // Replace the company's mapping set atomically.
      await tx.financialStatementAccountMapping.deleteMany({
        where: { companyId: user.companyId },
      });
      if (byAccount.size > 0) {
        await tx.financialStatementAccountMapping.createMany({
          data: [...byAccount.entries()].map(([accountId, statementLine]) => ({
            companyId: user.companyId,
            accountId,
            statementLine,
          })),
        });
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "FinancialStatementMapping",
        entityId: null,
        description: `Pemetaan akun ke laporan keuangan diperbarui (${byAccount.size} akun).`,
        after: { mappings: Object.fromEntries(byAccount) },
      });
    });

    revalidatePath("/settings/financial-report-mapping");
    revalidatePath("/reports/balance-sheet");
    revalidatePath("/reports/income-statement");
    revalidatePath("/reports/financial-notes");
    return { ok: true, message: "Pemetaan laporan keuangan disimpan." };
  } catch (error) {
    return handleActionError(error);
  }
}

/** Upserts one CALK section note. */
export async function saveFinancialNoteAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof noteSchema>;
  try {
    parsed = noteSchema.parse({
      sectionKey: formData.get("sectionKey"),
      title: formData.get("title"),
      content: formData.get("content") ?? "",
    });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError();
    throw error;
  }

  if (!CALK_SECTION_KEYS.has(parsed.sectionKey)) {
    return { ok: false, error: "Bagian catatan tidak dikenal.", code: "VALIDATION" };
  }

  try {
    const user = await requireActionUser("financialNotes.manage");

    await prisma.$transaction(async (tx) => {
      const existing = await tx.financialStatementNote.findFirst({
        where: { companyId: user.companyId, sectionKey: parsed.sectionKey },
        select: { id: true, content: true },
      });

      if (existing) {
        await tx.financialStatementNote.update({
          where: { id: existing.id },
          data: {
            title: parsed.title,
            content: parsed.content,
            updatedById: user.id,
          },
        });
      } else {
        await tx.financialStatementNote.create({
          data: {
            companyId: user.companyId,
            sectionKey: parsed.sectionKey,
            title: parsed.title,
            content: parsed.content,
            updatedById: user.id,
          },
        });
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: existing ? "UPDATE" : "CREATE",
        entityType: "FinancialStatementNote",
        entityId: parsed.sectionKey,
        description: `Catatan CALK ${parsed.title} disimpan.`,
        after: { sectionKey: parsed.sectionKey, contentLength: parsed.content.length },
      });
    });

    revalidatePath("/reports/financial-notes");
    return { ok: true, message: "Catatan disimpan." };
  } catch (error) {
    return handleActionError(error);
  }
}
