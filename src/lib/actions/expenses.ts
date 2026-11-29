"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth-guards";
import { ActionError, type ActionResult } from "@/lib/errors";
import { todayKey } from "@/lib/periods";
import { auditActor, writeAuditLog } from "@/lib/audit";
import {
  postJournal,
  resolveReceiptAccountId,
  roundMoney,
  reverseJournal,
} from "@/lib/journal";
import { requireTaxAccount } from "@/lib/tax/accounts";
import { calculatePph23 } from "@/lib/tax/engine";
import { PAYMENT_METHODS } from "@/lib/constants";

const uuid = z.string().uuid();
const paymentMethodSchema = z.enum(
  PAYMENT_METHODS.map((method) => method.value) as [
    (typeof PAYMENT_METHODS)[number]["value"],
    ...(typeof PAYMENT_METHODS)[number]["value"][],
  ],
);

const expenseFieldsSchema = z.object({
  expenseAccountId: uuid,
  expenseDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal tidak valid."),
  amount: z.coerce
    .number()
    .positive("Jumlah harus lebih dari 0.")
    .max(1_000_000_000_000, "Jumlah terlalu besar."),
  description: z.string().trim().min(1, "Deskripsi wajib diisi.").max(500),
  reference: z.preprocess(
    (value) =>
      value === null ||
      (typeof value === "string" && value.trim() === "")
        ? undefined
        : value,
    z.string().trim().max(100, "Referensi maksimal 100 karakter.").optional(),
  ),
  memo: z.preprocess(
    (value) =>
      value === null ||
      (typeof value === "string" && value.trim() === "")
        ? undefined
        : value,
    z.string().trim().max(500, "Memo maksimal 500 karakter.").optional(),
  ),
  paymentMethod: paymentMethodSchema,
  partnerId: z.preprocess(
    (value) =>
      value === null ||
      (typeof value === "string" && (value.trim() === "" || value === "none"))
        ? undefined
        : value,
    z.string().uuid("Mitra tidak valid.").optional(),
  ),
  pph23ObjectKey: z
    .enum(["", "DIVIDEND", "INTEREST", "ROYALTY", "PRIZE", "SERVICE_TECHNICAL", "RENT_ASSET"])
    .optional()
    .or(z.literal("")),
});

const createSchema = expenseFieldsSchema.extend({
  clientRequestId: uuid,
});

const updateSchema = expenseFieldsSchema.extend({
  expenseId: uuid,
});

const idSchema = z.object({ expenseId: uuid });

const voidSchema = z.object({
  expenseId: uuid,
  reason: z.string().trim().min(1, "Alasan void wajib diisi.").max(500),
});

function parseForm<T extends z.ZodTypeAny>(
  schema: T,
  formData: FormData,
): z.infer<T> {
  return schema.parse(
    Object.fromEntries(
      [...formData.entries()].map(([key, value]) => [
        key,
        typeof value === "string" ? value : value,
      ]),
    ),
  );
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
  console.error("[expenses action]", error);
  return {
    ok: false,
    error: "Terjadi kesalahan pada server. Silakan coba lagi.",
    code: "BUSINESS",
  };
}

function revalidateExpenses(expenseId?: string) {
  revalidatePath("/expenses");
  revalidatePath("/journals");
  if (expenseId) revalidatePath(`/expenses/${expenseId}`);
}

async function nextExpenseNumber(
  tx: Prisma.TransactionClient,
  companyId: string,
): Promise<string> {
  const prefix = `EXP-${todayKey().replaceAll("-", "")}`;
  const last = await tx.expense.findFirst({
    where: { companyId, expenseNumber: { startsWith: prefix } },
    orderBy: { expenseNumber: "desc" },
    select: { expenseNumber: true },
  });

  let sequence = 1;
  if (last) {
    const parsed = Number.parseInt(
      last.expenseNumber.slice(last.expenseNumber.lastIndexOf("-") + 1),
      10,
    );
    if (Number.isFinite(parsed) && parsed >= 0) sequence = parsed + 1;
  }

  return `${prefix}-${String(sequence).padStart(4, "0")}`;
}

/** Expense account must be a postable, active EXPENSE account of this company. */
async function requireExpenseAccount(
  tx: Prisma.TransactionClient,
  companyId: string,
  accountId: string,
) {
  const account = await tx.account.findFirst({
    where: { id: accountId, companyId },
    select: { id: true, name: true, type: true, isActive: true, isPostable: true },
  });
  if (!account) {
    throw new ActionError("Akun beban tidak ditemukan.", "NOT_FOUND");
  }
  if (!account.isActive || !account.isPostable || account.type !== "EXPENSE") {
    throw new ActionError(
      "Akun harus aktif, dapat diposting, dan bertipe Beban (EXPENSE).",
      "VALIDATION",
    );
  }
  return account;
}

/** Optional payee must be an active supplier-type partner of this company. */
async function requireExpensePartner(
  tx: Prisma.TransactionClient,
  companyId: string,
  partnerId: string | undefined,
) {
  if (!partnerId) return null;
  const partner = await tx.businessPartner.findFirst({
    where: { id: partnerId, companyId, isActive: true },
    select: { id: true, partnerType: true },
  });
  if (!partner) {
    throw new ActionError("Mitra penerima pembayaran tidak ditemukan.", "NOT_FOUND");
  }
  if (partner.partnerType === "CUSTOMER") {
    throw new ActionError(
      "Mitra bertipe pelanggan tidak dapat menjadi penerima pembayaran beban.",
      "VALIDATION",
    );
  }
  return partner;
}

async function getExpenseOrThrow(
  tx: Prisma.TransactionClient,
  companyId: string,
  expenseId: string,
) {
  const expense = await tx.expense.findFirst({
    where: { id: expenseId, companyId },
  });
  if (!expense) {
    throw new ActionError("Pengeluaran tidak ditemukan.", "NOT_FOUND");
  }
  return expense;
}

function expenseSnapshot(expense: {
  expenseNumber: string;
  expenseAccountId: string;
  expenseDate: Date;
  amount: Prisma.Decimal;
  description: string;
  reference: string | null;
  memo: string | null;
  paymentMethod: string;
  status: string;
}) {
  return {
    expenseNumber: expense.expenseNumber,
    expenseAccountId: expense.expenseAccountId,
    expenseDate: expense.expenseDate.toISOString().slice(0, 10),
    amount: Number(expense.amount),
    description: expense.description,
    reference: expense.reference,
    memo: expense.memo,
    paymentMethod: expense.paymentMethod,
    status: expense.status,
  };
}

export async function createExpenseAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof createSchema>;
  try {
    parsed = parseForm(createSchema, formData);
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    const user = await requireActionUser("expenses.manage");

    const existing = await prisma.expense.findFirst({
      where: { companyId: user.companyId, clientRequestId: parsed.clientRequestId },
      select: { id: true, expenseNumber: true },
    });
    if (existing) {
      return {
        ok: true,
        id: existing.id,
        message: `Pengeluaran ${existing.expenseNumber} sudah tercatat.`,
      };
    }

    const expense = await prisma.$transaction(async (tx) => {
      await requireExpenseAccount(tx, user.companyId, parsed.expenseAccountId);
      const pph23ObjectKey = parsed.pph23ObjectKey || null;
      if (pph23ObjectKey && !parsed.partnerId) {
        throw new ActionError(
          "Objek PPh 23 memerlukan mitra penerima pembayaran.",
          "VALIDATION",
        );
      }
      await requireExpensePartner(tx, user.companyId, parsed.partnerId);
      const expenseNumber = await nextExpenseNumber(tx, user.companyId);
      const created = await tx.expense.create({
        data: {
          companyId: user.companyId,
          expenseNumber,
          expenseAccountId: parsed.expenseAccountId,
          expenseDate: new Date(`${parsed.expenseDate}T00:00:00.000Z`),
          amount: new Prisma.Decimal(parsed.amount),
          description: parsed.description,
          reference: parsed.reference,
          memo: parsed.memo,
          paymentMethod: parsed.paymentMethod,
          partnerId: parsed.partnerId ?? null,
          pph23ObjectKey,
          clientRequestId: parsed.clientRequestId,
          createdById: user.id,
        },
      });
      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CREATE",
        entityType: "Expense",
        entityId: created.id,
        description: `Pengeluaran ${expenseNumber} dibuat.`,
        after: expenseSnapshot(created),
      });
      return created;
    });

    revalidateExpenses(expense.id);
    return {
      ok: true,
      id: expense.id,
      message: `Pengeluaran ${expense.expenseNumber} dibuat sebagai draft.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updateExpenseAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof updateSchema>;
  try {
    parsed = parseForm(updateSchema, formData);
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    const user = await requireActionUser("expenses.manage");

    await prisma.$transaction(async (tx) => {
      const expense = await getExpenseOrThrow(tx, user.companyId, parsed.expenseId);
      if (expense.status !== "DRAFT") {
        throw new ActionError(
          "Hanya pengeluaran berstatus draft yang dapat diubah.",
          "CONFLICT",
        );
      }
      await requireExpenseAccount(tx, user.companyId, parsed.expenseAccountId);
      const pph23ObjectKey = parsed.pph23ObjectKey || null;
      if (pph23ObjectKey && !parsed.partnerId) {
        throw new ActionError(
          "Objek PPh 23 memerlukan mitra penerima pembayaran.",
          "VALIDATION",
        );
      }
      await requireExpensePartner(tx, user.companyId, parsed.partnerId);

      const updated = await tx.expense.update({
        where: { id: expense.id },
        data: {
          expenseAccountId: parsed.expenseAccountId,
          expenseDate: new Date(`${parsed.expenseDate}T00:00:00.000Z`),
          amount: new Prisma.Decimal(parsed.amount),
          description: parsed.description,
          reference: parsed.reference,
          memo: parsed.memo,
          paymentMethod: parsed.paymentMethod,
          partnerId: parsed.partnerId ?? null,
          pph23ObjectKey,
        },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "Expense",
        entityId: expense.id,
        description: `Pengeluaran ${expense.expenseNumber} diperbarui.`,
        before: expenseSnapshot(expense),
        after: expenseSnapshot(updated),
      });
    });

    revalidateExpenses(parsed.expenseId);
    return { ok: true, message: "Pengeluaran diperbarui." };
  } catch (error) {
    return handleActionError(error);
  }
}

/** DRAFT → POSTED: Dr expense account / Cr cash-bank account. */
export async function postExpenseAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof idSchema>;
  try {
    parsed = parseForm(idSchema, formData);
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    const user = await requireActionUser("expenses.manage");

    await prisma.$transaction(async (tx) => {
      const expense = await getExpenseOrThrow(tx, user.companyId, parsed.expenseId);

      const claimed = await tx.expense.updateMany({
        where: { id: expense.id, companyId: user.companyId, status: "DRAFT" },
        data: { status: "POSTED", postedAt: new Date(), postedById: user.id },
      });
      if (claimed.count === 0) {
        throw new ActionError(
          "Pengeluaran sudah diposting atau statusnya berubah.",
          "CONFLICT",
        );
      }

      const amount = roundMoney(expense.amount);
      const cashAccountId = await resolveReceiptAccountId(
        tx,
        user.companyId,
        expense.paymentMethod,
      );

      // PPh 23 withholding: only when the draft carries an explicit taxable
      // object and a payee partner that is not exempt. Rate resolved from the
      // versioned tax_rules registry at the expense date.
      let withholding: { tax: Prisma.Decimal; rate: Prisma.Decimal; ruleVersion: string | null } | null = null;
      if (expense.pph23ObjectKey && expense.partnerId) {
        const partner = await tx.businessPartner.findFirst({
          where: { id: expense.partnerId, companyId: user.companyId },
          select: { npwp: true, pph23Exempt: true },
        });
        if (partner && !partner.pph23Exempt) {
          const rules = await tx.taxRule.findMany({
            where: { isActive: true },
            select: {
              ruleKey: true, version: true, taxType: true, objectKey: true,
              rate: true, dppMethod: true, dppFactor: true, formula: true,
              effectiveFrom: true, effectiveTo: true,
            },
          });
          const calc = calculatePph23({
            objectKey: expense.pph23ObjectKey,
            base: expense.amount,
            hasNpwp: Boolean(partner.npwp),
            rules,
            on: expense.expenseDate,
          });
          if (!calc) {
            throw new ActionError(
              `Objek PPh 23 "${expense.pph23ObjectKey}" tidak memiliki aturan efektif per ${expense.expenseDate.toISOString().slice(0, 10)}.`,
              "BUSINESS",
            );
          }
          withholding = { tax: calc.tax, rate: calc.rate, ruleVersion: calc.ruleVersion };
        }
      }

      const withholdingAmount = withholding?.tax ?? new Prisma.Decimal(0);
      const journal = await postJournal(tx, {
        companyId: user.companyId,
        sourceType: "EXPENSE",
        sourceId: expense.id,
        description: `Pengeluaran ${expense.expenseNumber}: ${expense.description}`,
        memo: expense.memo ?? expense.reference ?? undefined,
        lines: [
          { accountId: expense.expenseAccountId, debit: amount },
          { accountId: cashAccountId, credit: amount.sub(withholdingAmount) },
          ...(withholdingAmount.gt(0)
            ? [
                {
                  accountId: await requireTaxAccount(tx, user.companyId, "PPH23_PAYABLE"),
                  credit: withholdingAmount,
                },
              ]
            : []),
        ],
        createdById: user.id,
        entryDate: expense.expenseDate,
      });

      if (withholding && withholdingAmount.gt(0) && expense.partnerId) {
        await tx.expense.update({
          where: { id: expense.id },
          data: { pph23Base: expense.amount, pph23Amount: withholdingAmount },
        });
        await tx.taxWithholding.create({
          data: {
            companyId: user.companyId,
            taxType: "PPH23",
            sourceType: "EXPENSE",
            sourceId: expense.id,
            partnerId: expense.partnerId,
            objectKey: expense.pph23ObjectKey!,
            baseAmount: expense.amount,
            rate: withholding.rate,
            taxAmount: withholdingAmount,
            period: expense.expenseDate.toISOString().slice(0, 7),
            ruleVersion: withholding.ruleVersion,
            journalEntryId: journal.id,
            createdById: user.id,
          },
        });
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "POST",
        entityType: "Expense",
        entityId: expense.id,
        description: `Pengeluaran ${expense.expenseNumber} diposting.`,
        before: { status: "DRAFT" },
        after: { status: "POSTED", amount: Number(amount) },
      });
    });

    revalidateExpenses(parsed.expenseId);
    return { ok: true, message: "Pengeluaran diposting." };
  } catch (error) {
    return handleActionError(error);
  }
}

/** POSTED → VOIDED: exact reversal of the original journal. */
export async function voidExpenseAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof voidSchema>;
  try {
    parsed = parseForm(voidSchema, formData);
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    const user = await requireActionUser("expenses.manage");

    await prisma.$transaction(async (tx) => {
      const expense = await getExpenseOrThrow(tx, user.companyId, parsed.expenseId);
      if (expense.status !== "POSTED") {
        throw new ActionError(
          "Hanya pengeluaran berstatus tercatat yang dapat di-void.",
          "CONFLICT",
        );
      }

      const claimed = await tx.expense.updateMany({
        where: { id: expense.id, companyId: user.companyId, status: "POSTED" },
        data: {
          status: "VOIDED",
          voidedAt: new Date(),
          voidedById: user.id,
          voidReason: parsed.reason,
        },
      });
      if (claimed.count === 0) {
        throw new ActionError(
          "Pengeluaran sudah di-void oleh pengguna lain.",
          "CONFLICT",
        );
      }

      const originalJournal = await tx.journalEntry.findFirst({
        where: {
          companyId: user.companyId,
          sourceType: "EXPENSE",
          sourceId: expense.id,
        },
        select: { id: true },
      });
      if (!originalJournal) {
        throw new ActionError(
          "Jurnal pengeluaran tidak ditemukan; tidak dapat melakukan reversal.",
          "BUSINESS",
        );
      }
      await reverseJournal(tx, {
        companyId: user.companyId,
        sourceType: "EXPENSE_VOID",
        sourceId: expense.id,
        reversesEntryId: originalJournal.id,
        description: `Void pengeluaran ${expense.expenseNumber}`,
        memo: `Alasan: ${parsed.reason}`,
        createdById: user.id,
      });

      // Void any PPh 23 withholding recorded for this expense so registers
      // stop counting it (the journal reversal already mirrors the payable).
      await tx.taxWithholding.updateMany({
        where: {
          companyId: user.companyId,
          sourceType: "EXPENSE",
          sourceId: expense.id,
          status: "POSTED",
        },
        data: { status: "VOIDED" },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "VOID",
        entityType: "Expense",
        entityId: expense.id,
        description: `Pengeluaran ${expense.expenseNumber} di-void.`,
        before: { status: "POSTED" },
        after: { status: "VOIDED", voidReason: parsed.reason },
      });
    });

    revalidateExpenses(parsed.expenseId);
    return { ok: true, message: "Pengeluaran di-void dan jurnal dibalik." };
  } catch (error) {
    return handleActionError(error);
  }
}

/** DRAFT → CANCELLED. Posted expenses must be voided instead. */
export async function cancelExpenseAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof idSchema>;
  try {
    parsed = parseForm(idSchema, formData);
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    const user = await requireActionUser("expenses.manage");

    await prisma.$transaction(async (tx) => {
      const expense = await getExpenseOrThrow(tx, user.companyId, parsed.expenseId);
      const claimed = await tx.expense.updateMany({
        where: { id: expense.id, companyId: user.companyId, status: "DRAFT" },
        data: { status: "CANCELLED" },
      });
      if (claimed.count === 0) {
        throw new ActionError(
          "Hanya pengeluaran berstatus draft yang dapat dibatalkan.",
          "CONFLICT",
        );
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CANCEL",
        entityType: "Expense",
        entityId: expense.id,
        description: `Draft pengeluaran ${expense.expenseNumber} dibatalkan.`,
        before: { status: "DRAFT" },
        after: { status: "CANCELLED" },
      });
    });

    revalidateExpenses(parsed.expenseId);
    return { ok: true, message: "Draft pengeluaran dibatalkan." };
  } catch (error) {
    return handleActionError(error);
  }
}
