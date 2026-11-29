"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth-guards";
import { ActionError, type ActionResult } from "@/lib/errors";
import { todayKey } from "@/lib/periods";
import { auditActor, writeAuditLog } from "@/lib/audit";
import { postJournal, reverseJournal } from "@/lib/journal";

const uuid = z.string().uuid();

const lineSchema = z.object({
  accountId: uuid,
  debit: z.coerce.number().min(0).max(1_000_000_000_000),
  credit: z.coerce.number().min(0).max(1_000_000_000_000),
});

const balanceFieldsSchema = z.object({
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal tidak valid."),
  memo: z.preprocess(
    (value) =>
      value === null || (typeof value === "string" && value.trim() === "")
        ? undefined
        : value,
    z.string().trim().max(500, "Memo maksimal 500 karakter.").optional(),
  ),
  lines: z.array(lineSchema).min(1, "Minimal satu baris akun diperlukan."),
});

const createSchema = balanceFieldsSchema.extend({ clientRequestId: uuid });
const updateSchema = balanceFieldsSchema.extend({ balanceId: uuid });
const idSchema = z.object({ balanceId: uuid });
const voidSchema = z.object({
  balanceId: uuid,
  reason: z.string().trim().min(1, "Alasan void wajib diisi.").max(500),
});

interface ParsedLine {
  accountId: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
}

function parseLines(raw: unknown): { accountId: string; debit: number; credit: number }[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.map((row) => ({
          accountId: String((row as { accountId?: unknown }).accountId ?? ""),
          debit: Number((row as { debit?: unknown }).debit ?? 0),
          credit: Number((row as { credit?: unknown }).credit ?? 0),
        }))
      : [];
  } catch {
    return [];
  }
}

function parseFormData(formData: FormData) {
  const entries: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    entries[key] = typeof value === "string" ? value : undefined;
  }
  entries.lines = parseLines(entries.lines);
  return entries;
}

function validationError(error: z.ZodError): ActionResult {
  const flattened = error.flatten();
  const fieldErrors: Record<string, string[]> = {};
  const source = flattened.fieldErrors as Record<string, string[] | undefined>;
  for (const [key, messages] of Object.entries(source)) {
    if (messages?.length) fieldErrors[key] = messages;
  }
  return {
    ok: false,
    error: "Periksa kembali data yang Anda masukkan.",
    code: "VALIDATION",
    fieldErrors,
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
  console.error("[opening-balances action]", error);
  return {
    ok: false,
    error: "Terjadi kesalahan pada server. Silakan coba lagi.",
    code: "BUSINESS",
  };
}

function revalidateBalances(id?: string) {
  revalidatePath("/accounting/opening-balances");
  revalidatePath("/journals");
  revalidatePath("/reports/trial-balance");
  revalidatePath("/reports/general-ledger");
  if (id) revalidatePath(`/accounting/opening-balances/${id}`);
}

async function nextBalanceNumber(
  tx: Prisma.TransactionClient,
  companyId: string,
): Promise<string> {
  const prefix = `OB-${todayKey().replaceAll("-", "")}`;
  const last = await tx.openingBalance.findFirst({
    where: { companyId, balanceNumber: { startsWith: prefix } },
    orderBy: { balanceNumber: "desc" },
    select: { balanceNumber: true },
  });
  let sequence = 1;
  if (last) {
    const parsed = Number.parseInt(
      last.balanceNumber.slice(last.balanceNumber.lastIndexOf("-") + 1),
      10,
    );
    if (Number.isFinite(parsed) && parsed >= 0) sequence = parsed + 1;
  }
  return `${prefix}-${String(sequence).padStart(4, "0")}`;
}

/**
 * Validates and normalizes lines: positive single-sided amounts, no duplicate
 * accounts, debits == credits, and every account a postable account of this
 * company. The user must explicitly provide the balancing side — no equity
 * account is ever auto-selected.
 */
async function normalizeLines(
  tx: Prisma.TransactionClient,
  companyId: string,
  raw: { accountId: string; debit: number; credit: number }[],
): Promise<ParsedLine[]> {
  const seen = new Set<string>();
  const lines: ParsedLine[] = [];
  let totalDebit = new Prisma.Decimal(0);
  let totalCredit = new Prisma.Decimal(0);

  for (const row of raw) {
    if (seen.has(row.accountId)) {
      throw new ActionError(
        "Setiap akun hanya boleh muncul sekali dalam saldo awal.",
        "VALIDATION",
      );
    }
    seen.add(row.accountId);

    const debit = new Prisma.Decimal(row.debit);
    const credit = new Prisma.Decimal(row.credit);
    if (debit.lt(0) || credit.lt(0)) {
      throw new ActionError("Jumlah tidak boleh negatif.", "VALIDATION");
    }
    if (debit.gt(0) && credit.gt(0)) {
      throw new ActionError(
        "Satu baris tidak boleh memiliki debit dan kredit sekaligus.",
        "VALIDATION",
      );
    }
    if (debit.isZero() && credit.isZero()) {
      throw new ActionError(
        "Setiap baris harus memiliki debit atau kredit lebih dari nol.",
        "VALIDATION",
      );
    }

    const account = await tx.account.findFirst({
      where: { id: row.accountId, companyId },
      select: { id: true, isActive: true, isPostable: true },
    });
    if (!account) {
      throw new ActionError("Akun tidak ditemukan.", "NOT_FOUND");
    }
    if (!account.isActive || !account.isPostable) {
      throw new ActionError(
        "Hanya akun aktif dan dapat diposting yang boleh dipakai.",
        "VALIDATION",
      );
    }

    totalDebit = totalDebit.add(debit);
    totalCredit = totalCredit.add(credit);
    lines.push({ accountId: row.accountId, debit, credit });
  }

  if (lines.length === 0) {
    throw new ActionError("Minimal satu baris akun diperlukan.", "VALIDATION");
  }
  if (!totalDebit.equals(totalCredit)) {
    throw new ActionError(
      `Saldo awal tidak balance: debit ${totalDebit.toString()} != kredit ${totalCredit.toString()}.`,
      "VALIDATION",
    );
  }
  return lines;
}

async function getBalanceOrThrow(
  tx: Prisma.TransactionClient,
  companyId: string,
  balanceId: string,
) {
  const balance = await tx.openingBalance.findFirst({
    where: { id: balanceId, companyId },
    include: { lines: true },
  });
  if (!balance) {
    throw new ActionError("Saldo awal tidak ditemukan.", "NOT_FOUND");
  }
  return balance;
}

function balanceSnapshot(balance: {
  balanceNumber: string;
  effectiveDate: Date;
  memo: string | null;
  status: string;
}) {
  return {
    balanceNumber: balance.balanceNumber,
    effectiveDate: balance.effectiveDate.toISOString().slice(0, 10),
    memo: balance.memo,
    status: balance.status,
  };
}

export async function createOpeningBalanceAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof createSchema>;
  try {
    parsed = createSchema.parse(parseFormData(formData));
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    const user = await requireActionUser("openingBalances.manage");

    const existing = await prisma.openingBalance.findFirst({
      where: { companyId: user.companyId, clientRequestId: parsed.clientRequestId },
      select: { id: true, balanceNumber: true },
    });
    if (existing) {
      return {
        ok: true,
        id: existing.id,
        message: `Saldo awal ${existing.balanceNumber} sudah tercatat.`,
      };
    }

    const posted = await prisma.openingBalance.findFirst({
      where: { companyId: user.companyId, status: "POSTED" },
      select: { id: true },
    });
    if (posted) {
      return {
        ok: false,
        error:
          "Perusahaan sudah memiliki saldo awal yang diposting. Void dulu saldo tersebut untuk menggantinya.",
        code: "CONFLICT",
      };
    }

    const balance = await prisma.$transaction(async (tx) => {
      const lines = await normalizeLines(tx, user.companyId, parsed.lines);
      const balanceNumber = await nextBalanceNumber(tx, user.companyId);
      const created = await tx.openingBalance.create({
        data: {
          companyId: user.companyId,
          balanceNumber,
          effectiveDate: new Date(`${parsed.effectiveDate}T00:00:00.000Z`),
          memo: parsed.memo,
          clientRequestId: parsed.clientRequestId,
          createdById: user.id,
          lines: {
            create: lines.map((line) => ({
              companyId: user.companyId,
              accountId: line.accountId,
              debit: line.debit,
              credit: line.credit,
            })),
          },
        },
      });
      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CREATE",
        entityType: "OpeningBalance",
        entityId: created.id,
        description: `Saldo awal ${balanceNumber} dibuat.`,
        after: {
          ...balanceSnapshot(created),
          lines: lines.map((l) => ({
            accountId: l.accountId,
            debit: Number(l.debit),
            credit: Number(l.credit),
          })),
        },
      });
      return created;
    });

    revalidateBalances(balance.id);
    return {
      ok: true,
      id: balance.id,
      message: `Saldo awal ${balance.balanceNumber} dibuat sebagai draft.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updateOpeningBalanceAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof updateSchema>;
  try {
    parsed = updateSchema.parse(parseFormData(formData));
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    const user = await requireActionUser("openingBalances.manage");

    await prisma.$transaction(async (tx) => {
      const balance = await getBalanceOrThrow(tx, user.companyId, parsed.balanceId);
      if (balance.status !== "DRAFT") {
        throw new ActionError(
          "Hanya saldo awal berstatus draft yang dapat diubah.",
          "CONFLICT",
        );
      }
      const lines = await normalizeLines(tx, user.companyId, parsed.lines);

      await tx.openingBalanceLine.deleteMany({
        where: { openingBalanceId: balance.id, companyId: user.companyId },
      });
      const updated = await tx.openingBalance.update({
        where: { id: balance.id },
        data: {
          effectiveDate: new Date(`${parsed.effectiveDate}T00:00:00.000Z`),
          memo: parsed.memo,
          lines: {
            create: lines.map((line) => ({
              companyId: user.companyId,
              accountId: line.accountId,
              debit: line.debit,
              credit: line.credit,
            })),
          },
        },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "OpeningBalance",
        entityId: balance.id,
        description: `Saldo awal ${balance.balanceNumber} diperbarui.`,
        before: {
          ...balanceSnapshot(balance),
          lines: balance.lines.map((l) => ({
            accountId: l.accountId,
            debit: Number(l.debit),
            credit: Number(l.credit),
          })),
        },
        after: {
          ...balanceSnapshot(updated),
          lines: lines.map((l) => ({
            accountId: l.accountId,
            debit: Number(l.debit),
            credit: Number(l.credit),
          })),
        },
      });
    });

    revalidateBalances(parsed.balanceId);
    return { ok: true, message: "Saldo awal diperbarui." };
  } catch (error) {
    return handleActionError(error);
  }
}

/** DRAFT → POSTED: one balanced journal at the effective cutover date. */
export async function postOpeningBalanceAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof idSchema>;
  try {
    parsed = idSchema.parse(parseFormData(formData));
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    const user = await requireActionUser("openingBalances.manage");

    await prisma.$transaction(async (tx) => {
      const balance = await getBalanceOrThrow(tx, user.companyId, parsed.balanceId);

      const claimed = await tx.openingBalance.updateMany({
        where: { id: balance.id, companyId: user.companyId, status: "DRAFT" },
        data: { status: "POSTED", postedAt: new Date(), postedById: user.id },
      });
      if (claimed.count === 0) {
        throw new ActionError(
          "Saldo awal sudah diposting atau statusnya berubah.",
          "CONFLICT",
        );
      }

      if (balance.lines.length === 0) {
        throw new ActionError("Saldo awal tidak memiliki baris akun.", "BUSINESS");
      }
      const totalDebit = balance.lines.reduce(
        (s, l) => s.add(l.debit),
        new Prisma.Decimal(0),
      );
      const totalCredit = balance.lines.reduce(
        (s, l) => s.add(l.credit),
        new Prisma.Decimal(0),
      );
      if (!totalDebit.equals(totalCredit)) {
        throw new ActionError(
          "Saldo awal tidak balance; jurnal tidak dapat diposting.",
          "BUSINESS",
        );
      }

      // Guard against a second POSTED balance (partial unique index backstops).
      const other = await tx.openingBalance.findFirst({
        where: {
          companyId: user.companyId,
          status: "POSTED",
          id: { not: balance.id },
        },
        select: { id: true },
      });
      if (other) {
        throw new ActionError(
          "Perusahaan sudah memiliki saldo awal yang diposting.",
          "CONFLICT",
        );
      }

      // Cutover protection: the opening balance IS the company's position at
      // effectiveDate, so no operational journal may already exist on or
      // before that date — otherwise history would be double-counted.
      // OPENING_BALANCE/OPENING_BALANCE_VOID journals are excluded so a
      // previously voided opening balance can be replaced safely.
      // Convention: operational transactions must be dated strictly AFTER the
      // cutover date; transactions on the effective date itself are rejected.
      const priorOperational = await tx.journalEntry.findFirst({
        where: {
          companyId: user.companyId,
          entryDate: { lte: balance.effectiveDate },
          sourceType: { notIn: ["OPENING_BALANCE", "OPENING_BALANCE_VOID"] },
        },
        select: { id: true },
      });
      if (priorOperational) {
        throw new ActionError(
          "Tanggal efektif saldo awal harus mendahului seluruh aktivitas jurnal operasional. Terdapat jurnal operasional pada atau sebelum tanggal tersebut — pilih tanggal cutover yang lebih awal.",
          "CONFLICT",
        );
      }

      await postJournal(tx, {
        companyId: user.companyId,
        sourceType: "OPENING_BALANCE",
        sourceId: balance.id,
        description: `Saldo awal ${balance.balanceNumber}`,
        memo: balance.memo ?? `Tanggal efektif ${balance.effectiveDate.toISOString().slice(0, 10)}`,
        lines: balance.lines.map((line) => ({
          accountId: line.accountId,
          debit: line.debit,
          credit: line.credit,
        })),
        createdById: user.id,
        entryDate: balance.effectiveDate,
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "POST",
        entityType: "OpeningBalance",
        entityId: balance.id,
        description: `Saldo awal ${balance.balanceNumber} diposting.`,
        before: { status: "DRAFT" },
        after: { status: "POSTED" },
      });
    });

    revalidateBalances(parsed.balanceId);
    return { ok: true, message: "Saldo awal diposting." };
  } catch (error) {
    return handleActionError(error);
  }
}

/** POSTED → VOIDED: exact reversal of the original journal. */
export async function voidOpeningBalanceAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof voidSchema>;
  try {
    parsed = voidSchema.parse(parseFormData(formData));
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    const user = await requireActionUser("openingBalances.manage");

    await prisma.$transaction(async (tx) => {
      const balance = await getBalanceOrThrow(tx, user.companyId, parsed.balanceId);
      if (balance.status !== "POSTED") {
        throw new ActionError(
          "Hanya saldo awal berstatus tercatat yang dapat di-void.",
          "CONFLICT",
        );
      }

      const claimed = await tx.openingBalance.updateMany({
        where: { id: balance.id, companyId: user.companyId, status: "POSTED" },
        data: {
          status: "VOIDED",
          voidedAt: new Date(),
          voidedById: user.id,
          voidReason: parsed.reason,
        },
      });
      if (claimed.count === 0) {
        throw new ActionError(
          "Saldo awal sudah di-void oleh pengguna lain.",
          "CONFLICT",
        );
      }

      const originalJournal = await tx.journalEntry.findFirst({
        where: {
          companyId: user.companyId,
          sourceType: "OPENING_BALANCE",
          sourceId: balance.id,
        },
        select: { id: true },
      });
      if (!originalJournal) {
        throw new ActionError(
          "Jurnal saldo awal tidak ditemukan; tidak dapat melakukan reversal.",
          "BUSINESS",
        );
      }
      await reverseJournal(tx, {
        companyId: user.companyId,
        sourceType: "OPENING_BALANCE_VOID",
        sourceId: balance.id,
        reversesEntryId: originalJournal.id,
        description: `Void saldo awal ${balance.balanceNumber}`,
        memo: `Alasan: ${parsed.reason}`,
        createdById: user.id,
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "VOID",
        entityType: "OpeningBalance",
        entityId: balance.id,
        description: `Saldo awal ${balance.balanceNumber} di-void.`,
        before: { status: "POSTED" },
        after: { status: "VOIDED", voidReason: parsed.reason },
      });
    });

    revalidateBalances(parsed.balanceId);
    return { ok: true, message: "Saldo awal di-void dan jurnal dibalik." };
  } catch (error) {
    return handleActionError(error);
  }
}

/** DRAFT → CANCELLED. Posted balances must be voided instead. */
export async function cancelOpeningBalanceAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof idSchema>;
  try {
    parsed = idSchema.parse(parseFormData(formData));
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    const user = await requireActionUser("openingBalances.manage");

    await prisma.$transaction(async (tx) => {
      const balance = await getBalanceOrThrow(tx, user.companyId, parsed.balanceId);
      const claimed = await tx.openingBalance.updateMany({
        where: { id: balance.id, companyId: user.companyId, status: "DRAFT" },
        data: { status: "CANCELLED" },
      });
      if (claimed.count === 0) {
        throw new ActionError(
          "Hanya saldo awal berstatus draft yang dapat dibatalkan.",
          "CONFLICT",
        );
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CANCEL",
        entityType: "OpeningBalance",
        entityId: balance.id,
        description: `Draft saldo awal ${balance.balanceNumber} dibatalkan.`,
        before: { status: "DRAFT" },
        after: { status: "CANCELLED" },
      });
    });

    revalidateBalances(parsed.balanceId);
    return { ok: true, message: "Draft saldo awal dibatalkan." };
  } catch (error) {
    return handleActionError(error);
  }
}
