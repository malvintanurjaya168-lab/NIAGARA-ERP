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
  reverseJournal,
} from "@/lib/journal";
import { calculatePph23 } from "@/lib/tax/engine";
import { requireTaxAccount } from "@/lib/tax/accounts";
import { allocationAccountDebits, getReceiptPayableInfo } from "@/lib/payables";
import { PAYMENT_METHODS } from "@/lib/constants";

const uuid = z.string().uuid();
const paymentMethodSchema = z.enum(
  PAYMENT_METHODS.map((method) => method.value) as [
    (typeof PAYMENT_METHODS)[number]["value"],
    ...(typeof PAYMENT_METHODS)[number]["value"][],
  ],
);

const allocationSchema = z.object({
  receiptId: uuid,
  amount: z.coerce
    .number()
    .positive("Jumlah alokasi harus lebih dari 0.")
    .max(1_000_000_000_000, "Jumlah alokasi terlalu besar."),
});

const paymentFieldsSchema = z.object({
  supplierId: uuid,
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal tidak valid."),
  paymentMethod: paymentMethodSchema,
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
  allocations: z
    .array(allocationSchema)
    .min(1, "Minimal satu alokasi penerimaan diperlukan."),
  pph23ObjectKey: z
    .enum(["", "DIVIDEND", "INTEREST", "ROYALTY", "PRIZE", "SERVICE_TECHNICAL", "RENT_ASSET"])
    .optional()
    .or(z.literal("")),
});

const createSchema = paymentFieldsSchema.extend({ clientRequestId: uuid });
const updateSchema = paymentFieldsSchema.extend({ paymentId: uuid });
const idSchema = z.object({ paymentId: uuid });
const voidSchema = z.object({
  paymentId: uuid,
  reason: z.string().trim().min(1, "Alasan void wajib diisi.").max(500),
});

function parseAllocations(raw: unknown): { receiptId: string; amount: number }[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.map((row) => ({
          receiptId: String((row as { receiptId?: unknown }).receiptId ?? ""),
          amount: Number((row as { amount?: unknown }).amount),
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
  entries.allocations = parseAllocations(entries.allocations);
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
  console.error("[supplier-payments action]", error);
  return {
    ok: false,
    error: "Terjadi kesalahan pada server. Silakan coba lagi.",
    code: "BUSINESS",
  };
}

function revalidatePayments(paymentId?: string) {
  revalidatePath("/supplier-payments");
  revalidatePath("/purchases");
  revalidatePath("/journals");
  if (paymentId) revalidatePath(`/supplier-payments/${paymentId}`);
}

async function nextPaymentNumber(
  tx: Prisma.TransactionClient,
  companyId: string,
): Promise<string> {
  const prefix = `SP-${todayKey().replaceAll("-", "")}`;
  const last = await tx.supplierPayment.findFirst({
    where: { companyId, paymentNumber: { startsWith: prefix } },
    orderBy: { paymentNumber: "desc" },
    select: { paymentNumber: true },
  });

  let sequence = 1;
  if (last) {
    const parsed = Number.parseInt(
      last.paymentNumber.slice(last.paymentNumber.lastIndexOf("-") + 1),
      10,
    );
    if (Number.isFinite(parsed) && parsed >= 0) sequence = parsed + 1;
  }

  return `${prefix}-${String(sequence).padStart(4, "0")}`;
}

async function requireSupplier(
  tx: Prisma.TransactionClient,
  companyId: string,
  supplierId: string,
) {
  const supplier = await tx.businessPartner.findFirst({
    where: { id: supplierId, companyId, isActive: true },
    select: { id: true, name: true, partnerType: true },
  });
  if (!supplier || (supplier.partnerType !== "SUPPLIER" && supplier.partnerType !== "BOTH")) {
    throw new ActionError("Pemasok tidak ditemukan atau tidak aktif.", "NOT_FOUND");
  }
  return supplier;
}

async function getPaymentOrThrow(
  tx: Prisma.TransactionClient,
  companyId: string,
  paymentId: string,
) {
  const payment = await tx.supplierPayment.findFirst({
    where: { id: paymentId, companyId },
    include: { allocations: true },
  });
  if (!payment) {
    throw new ActionError("Pembayaran supplier tidak ditemukan.", "NOT_FOUND");
  }
  return payment;
}

/**
 * Advisory xact locks per receipt, sorted — serializes concurrent payment
 * postings that touch the same receipts (same convention as warehouse locks).
 */
async function lockReceiptKeys(
  tx: Prisma.TransactionClient,
  companyId: string,
  receiptIds: string[],
): Promise<void> {
  const ids = [...new Set(receiptIds)].sort();
  for (const receiptId of ids) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`supplier-payment:${companyId}:${receiptId}`}))`;
  }
}

interface NormalizedAllocation {
  receiptId: string;
  amount: Prisma.Decimal;
}

function normalizeAllocations(
  allocations: { receiptId: string; amount: number }[],
): NormalizedAllocation[] {
  const seen = new Set<string>();
  const result: NormalizedAllocation[] = [];
  for (const row of allocations) {
    if (seen.has(row.receiptId)) {
      throw new ActionError(
        "Satu penerimaan hanya boleh dialokasikan sekali per pembayaran.",
        "VALIDATION",
      );
    }
    seen.add(row.receiptId);
    result.push({ receiptId: row.receiptId, amount: new Prisma.Decimal(row.amount) });
  }
  return result;
}

/**
 * Validates allocations against live payable positions. When `forPosting` is
 * true the payment's own allocations are excluded from the paid totals and
 * every receipt must still have outstanding >= allocated amount.
 */
async function validateAllocations(
  tx: Prisma.TransactionClient,
  companyId: string,
  supplierId: string,
  allocations: NormalizedAllocation[],
  options?: { forPosting?: boolean; excludePaymentId?: string },
): Promise<{ receiptNumbers: Map<string, string> }> {
  const receiptIds = allocations.map((row) => row.receiptId);

  // Every receipt must belong to a purchase of THIS supplier in THIS company.
  const receipts = await tx.purchaseReceipt.findMany({
    where: { companyId, id: { in: receiptIds } },
    select: {
      id: true,
      receiptNumber: true,
      purchase: { select: { supplierId: true } },
    },
  });
  const byId = new Map(receipts.map((row) => [row.id, row]));
  for (const allocation of allocations) {
    const receipt = byId.get(allocation.receiptId);
    if (!receipt || receipt.purchase.supplierId !== supplierId) {
      throw new ActionError(
        "Alokasi hanya boleh merujuk penerimaan milik pemasok yang sama.",
        "VALIDATION",
      );
    }
  }

  const payables = await getReceiptPayableInfo(tx, companyId, receiptIds, {
    excludePaymentId: options?.excludePaymentId,
  });

  const receiptNumbers = new Map<string, string>();
  for (const allocation of allocations) {
    const info = payables.get(allocation.receiptId);
    const receipt = byId.get(allocation.receiptId)!;
    receiptNumbers.set(allocation.receiptId, receipt.receiptNumber);
    if (!info?.hasJournal || info.creditLines.length === 0) {
      throw new ActionError(
        `Penerimaan ${receipt.receiptNumber} tidak memiliki jurnal terutang yang valid.`,
        "VALIDATION",
      );
    }
    if (options?.forPosting && allocation.amount.gt(info.outstanding)) {
      throw new ActionError(
        `Alokasi untuk ${receipt.receiptNumber} melebihi sisa tagihan (sisa ${info.outstanding.toString()}, dialokasikan ${allocation.amount.toString()}).`,
        "CONFLICT",
      );
    }
  }
  return { receiptNumbers };
}

function paymentSnapshot(payment: {
  paymentNumber: string;
  supplierId: string;
  paymentDate: Date;
  amount: Prisma.Decimal;
  paymentMethod: string;
  reference: string | null;
  memo: string | null;
  status: string;
}) {
  return {
    paymentNumber: payment.paymentNumber,
    supplierId: payment.supplierId,
    paymentDate: payment.paymentDate.toISOString().slice(0, 10),
    amount: Number(payment.amount),
    paymentMethod: payment.paymentMethod,
    reference: payment.reference,
    memo: payment.memo,
    status: payment.status,
  };
}

export async function createSupplierPaymentAction(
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
    const user = await requireActionUser("supplierPayments.manage");

    const existing = await prisma.supplierPayment.findFirst({
      where: { companyId: user.companyId, clientRequestId: parsed.clientRequestId },
      select: { id: true, paymentNumber: true },
    });
    if (existing) {
      return {
        ok: true,
        id: existing.id,
        message: `Pembayaran ${existing.paymentNumber} sudah tercatat.`,
      };
    }

    const allocations = normalizeAllocations(parsed.allocations);
    const total = allocations.reduce(
      (sum, row) => sum.add(row.amount),
      new Prisma.Decimal(0),
    );

    const payment = await prisma.$transaction(async (tx) => {
      await requireSupplier(tx, user.companyId, parsed.supplierId);
      await lockReceiptKeys(
        tx,
        user.companyId,
        allocations.map((row) => row.receiptId),
      );
      await validateAllocations(tx, user.companyId, parsed.supplierId, allocations);

      const paymentNumber = await nextPaymentNumber(tx, user.companyId);
      const created = await tx.supplierPayment.create({
        data: {
          companyId: user.companyId,
          paymentNumber,
          supplierId: parsed.supplierId,
          paymentDate: new Date(`${parsed.paymentDate}T00:00:00.000Z`),
          amount: total,
          paymentMethod: parsed.paymentMethod,
          reference: parsed.reference,
          memo: parsed.memo,
          clientRequestId: parsed.clientRequestId,
          pph23ObjectKey: parsed.pph23ObjectKey || null,
          createdById: user.id,
          allocations: {
            create: allocations.map((row) => ({
              companyId: user.companyId,
              receiptId: row.receiptId,
              amount: row.amount,
            })),
          },
        },
      });
      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CREATE",
        entityType: "SupplierPayment",
        entityId: created.id,
        description: `Pembayaran supplier ${paymentNumber} dibuat.`,
        after: {
          ...paymentSnapshot(created),
          allocations: allocations.map((row) => ({
            receiptId: row.receiptId,
            amount: Number(row.amount),
          })),
        },
      });
      return created;
    });

    revalidatePayments(payment.id);
    return {
      ok: true,
      id: payment.id,
      message: `Pembayaran ${payment.paymentNumber} dibuat sebagai draft.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

/** DRAFT edit: replace fields and allocations wholesale. */
export async function updateSupplierPaymentAction(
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
    const user = await requireActionUser("supplierPayments.manage");

    await prisma.$transaction(async (tx) => {
      const payment = await getPaymentOrThrow(tx, user.companyId, parsed.paymentId);
      if (payment.status !== "DRAFT") {
        throw new ActionError(
          "Hanya pembayaran berstatus draft yang dapat diubah.",
          "CONFLICT",
        );
      }

      const allocations = normalizeAllocations(parsed.allocations);
      const total = allocations.reduce(
        (sum, row) => sum.add(row.amount),
        new Prisma.Decimal(0),
      );

      await requireSupplier(tx, user.companyId, parsed.supplierId);
      await lockReceiptKeys(
        tx,
        user.companyId,
        allocations.map((row) => row.receiptId),
      );
      await validateAllocations(tx, user.companyId, parsed.supplierId, allocations);

      await tx.supplierPaymentAllocation.deleteMany({
        where: { paymentId: payment.id, companyId: user.companyId },
      });
      const updated = await tx.supplierPayment.update({
        where: { id: payment.id },
        data: {
          supplierId: parsed.supplierId,
          paymentDate: new Date(`${parsed.paymentDate}T00:00:00.000Z`),
          amount: total,
          paymentMethod: parsed.paymentMethod,
          reference: parsed.reference,
          memo: parsed.memo,
          pph23ObjectKey: parsed.pph23ObjectKey || null,
          allocations: {
            create: allocations.map((row) => ({
              companyId: user.companyId,
              receiptId: row.receiptId,
              amount: row.amount,
            })),
          },
        },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "SupplierPayment",
        entityId: payment.id,
        description: `Pembayaran ${payment.paymentNumber} diperbarui.`,
        before: {
          ...paymentSnapshot(payment),
          allocations: payment.allocations.map((row) => ({
            receiptId: row.receiptId,
            amount: Number(row.amount),
          })),
        },
        after: {
          ...paymentSnapshot(updated),
          allocations: allocations.map((row) => ({
            receiptId: row.receiptId,
            amount: Number(row.amount),
          })),
        },
      });
    });

    revalidatePayments(parsed.paymentId);
    return { ok: true, message: "Pembayaran diperbarui." };
  } catch (error) {
    return handleActionError(error);
  }
}

/**
 * DRAFT → POSTED. Claims the status, locks every allocated receipt,
 * revalidates outstanding balances, then posts one balanced journal:
 * Dr each receipt journal's AP account(s) / Cr cash-bank account.
 */
export async function postSupplierPaymentAction(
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
    const user = await requireActionUser("supplierPayments.manage");

    await prisma.$transaction(async (tx) => {
      const payment = await getPaymentOrThrow(tx, user.companyId, parsed.paymentId);

      const claimed = await tx.supplierPayment.updateMany({
        where: { id: payment.id, companyId: user.companyId, status: "DRAFT" },
        data: { status: "POSTED", postedAt: new Date(), postedById: user.id },
      });
      if (claimed.count === 0) {
        throw new ActionError(
          "Pembayaran sudah diposting atau statusnya berubah.",
          "CONFLICT",
        );
      }

      const allocations = payment.allocations.map((row) => ({
        receiptId: row.receiptId,
        amount: row.amount,
      }));
      if (allocations.length === 0) {
        throw new ActionError("Pembayaran tidak memiliki alokasi.", "BUSINESS");
      }

      // Serialize against concurrent postings on the same receipts, then
      // revalidate outstanding inside the lock — drafts of OTHER payments
      // don't reduce the payable, only POSTED ones do.
      await lockReceiptKeys(tx, user.companyId, allocations.map((row) => row.receiptId));
      const { receiptNumbers } = await validateAllocations(
        tx,
        user.companyId,
        payment.supplierId,
        allocations,
        { forPosting: true, excludePaymentId: payment.id },
      );

      const payables = await getReceiptPayableInfo(
        tx,
        user.companyId,
        allocations.map((row) => row.receiptId),
        { excludePaymentId: payment.id },
      );
      const debits = allocationAccountDebits(
        allocations.map((row) => ({
          receiptId: row.receiptId,
          amount: row.amount,
        })),
        payables,
      );

      const totalDebit = [...debits.values()].reduce(
        (sum, value) => sum.add(value),
        new Prisma.Decimal(0),
      );
      const cashAccountId = await resolveReceiptAccountId(
        tx,
        user.companyId,
        payment.paymentMethod,
      );

      // PPh 23 withholding (UU PPh Pasal 23): only when the draft payment
      // carries an explicit taxable object and the supplier is not exempt.
      // Rate is resolved from the versioned tax_rules registry at the
      // payment date; a missing rule fails closed (no withholding posted).
      let withholding: { tax: Prisma.Decimal; rate: Prisma.Decimal; ruleVersion: string | null } | null = null;
      if (payment.pph23ObjectKey) {
        const supplier = await tx.businessPartner.findFirst({
          where: { id: payment.supplierId, companyId: user.companyId },
          select: { npwp: true, pph23Exempt: true },
        });
        if (supplier && !supplier.pph23Exempt) {
          const rules = await tx.taxRule.findMany({
            where: { isActive: true },
            select: {
              ruleKey: true, version: true, taxType: true, objectKey: true,
              rate: true, dppMethod: true, dppFactor: true, formula: true,
              effectiveFrom: true, effectiveTo: true,
            },
          });
          const calc = calculatePph23({
            objectKey: payment.pph23ObjectKey,
            base: payment.amount,
            hasNpwp: Boolean(supplier.npwp),
            rules,
            on: payment.paymentDate,
          });
          if (!calc) {
            throw new ActionError(
              `Objek PPh 23 "${payment.pph23ObjectKey}" tidak memiliki aturan efektif per ${payment.paymentDate.toISOString().slice(0, 10)}.`,
              "BUSINESS",
            );
          }
          withholding = { tax: calc.tax, rate: calc.rate, ruleVersion: calc.ruleVersion };
        }
      }

      const withholdingAmount = withholding?.tax ?? new Prisma.Decimal(0);
      const journal = await postJournal(tx, {
        companyId: user.companyId,
        sourceType: "SUPPLIER_PAYMENT",
        sourceId: payment.id,
        description: `Pembayaran ${payment.paymentNumber} ke pemasok`,
        memo: payment.memo ?? payment.reference ?? undefined,
        lines: [
          ...[...debits.entries()].map(([accountId, debit]) => ({
            accountId,
            debit,
          })),
          {
            accountId: cashAccountId,
            credit: totalDebit.sub(withholdingAmount),
          },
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
        entryDate: payment.paymentDate,
      });

      if (withholding && withholdingAmount.gt(0)) {
        await tx.supplierPayment.update({
          where: { id: payment.id },
          data: {
            pph23Base: payment.amount,
            pph23Amount: withholdingAmount,
          },
        });
        await tx.taxWithholding.create({
          data: {
            companyId: user.companyId,
            taxType: "PPH23",
            sourceType: "SUPPLIER_PAYMENT",
            sourceId: payment.id,
            partnerId: payment.supplierId,
            objectKey: payment.pph23ObjectKey!,
            baseAmount: payment.amount,
            rate: withholding.rate,
            taxAmount: withholdingAmount,
            period: payment.paymentDate.toISOString().slice(0, 7),
            ruleVersion: withholding.ruleVersion,
            journalEntryId: journal.id,
            createdById: user.id,
          },
        });
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "POST",
        entityType: "SupplierPayment",
        entityId: payment.id,
        description: `Pembayaran ${payment.paymentNumber} diposting: ${allocations.length} penerimaan dialokasikan.`,
        before: { status: "DRAFT" },
        after: {
          status: "POSTED",
          amount: Number(payment.amount),
          pph23Amount: Number(withholdingAmount),
        },
        metadata: {
          paymentNumber: payment.paymentNumber,
          supplierId: payment.supplierId,
          allocations: allocations.map((row) => ({
            receiptId: row.receiptId,
            receiptNumber: receiptNumbers.get(row.receiptId) ?? null,
            amount: Number(row.amount),
          })),
        },
      });
    });

    revalidatePayments(parsed.paymentId);
    return { ok: true, message: "Pembayaran supplier diposting." };
  } catch (error) {
    return handleActionError(error);
  }
}

/** POSTED → VOIDED: exact reversal of the original payment journal. */
export async function voidSupplierPaymentAction(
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
    const user = await requireActionUser("supplierPayments.manage");

    await prisma.$transaction(async (tx) => {
      const payment = await getPaymentOrThrow(tx, user.companyId, parsed.paymentId);
      if (payment.status !== "POSTED") {
        throw new ActionError(
          "Hanya pembayaran berstatus tercatat yang dapat di-void.",
          "CONFLICT",
        );
      }

      await lockReceiptKeys(
        tx,
        user.companyId,
        payment.allocations.map((row) => row.receiptId),
      );

      const claimed = await tx.supplierPayment.updateMany({
        where: { id: payment.id, companyId: user.companyId, status: "POSTED" },
        data: {
          status: "VOIDED",
          voidedAt: new Date(),
          voidedById: user.id,
          voidReason: parsed.reason,
        },
      });
      if (claimed.count === 0) {
        throw new ActionError(
          "Pembayaran sudah di-void oleh pengguna lain.",
          "CONFLICT",
        );
      }

      const originalJournal = await tx.journalEntry.findFirst({
        where: {
          companyId: user.companyId,
          sourceType: "SUPPLIER_PAYMENT",
          sourceId: payment.id,
        },
        select: { id: true },
      });
      if (!originalJournal) {
        throw new ActionError(
          "Jurnal pembayaran tidak ditemukan; tidak dapat melakukan reversal.",
          "BUSINESS",
        );
      }
      await reverseJournal(tx, {
        companyId: user.companyId,
        sourceType: "SUPPLIER_PAYMENT_VOID",
        sourceId: payment.id,
        reversesEntryId: originalJournal.id,
        description: `Void pembayaran ${payment.paymentNumber}`,
        memo: `Alasan: ${parsed.reason}`,
        createdById: user.id,
      });

      // Void any PPh 23 withholding recorded for this payment.
      await tx.taxWithholding.updateMany({
        where: {
          companyId: user.companyId,
          sourceType: "SUPPLIER_PAYMENT",
          sourceId: payment.id,
          status: "POSTED",
        },
        data: { status: "VOIDED" },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "VOID",
        entityType: "SupplierPayment",
        entityId: payment.id,
        description: `Pembayaran ${payment.paymentNumber} di-void.`,
        before: { status: "POSTED" },
        after: { status: "VOIDED", voidReason: parsed.reason },
      });
    });

    revalidatePayments(parsed.paymentId);
    return { ok: true, message: "Pembayaran di-void dan jurnal dibalik." };
  } catch (error) {
    return handleActionError(error);
  }
}

/** DRAFT → CANCELLED. Posted payments must be voided instead. */
export async function cancelSupplierPaymentAction(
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
    const user = await requireActionUser("supplierPayments.manage");

    await prisma.$transaction(async (tx) => {
      const payment = await getPaymentOrThrow(tx, user.companyId, parsed.paymentId);
      const claimed = await tx.supplierPayment.updateMany({
        where: { id: payment.id, companyId: user.companyId, status: "DRAFT" },
        data: { status: "CANCELLED" },
      });
      if (claimed.count === 0) {
        throw new ActionError(
          "Hanya pembayaran berstatus draft yang dapat dibatalkan.",
          "CONFLICT",
        );
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CANCEL",
        entityType: "SupplierPayment",
        entityId: payment.id,
        description: `Draft pembayaran ${payment.paymentNumber} dibatalkan.`,
        before: { status: "DRAFT" },
        after: { status: "CANCELLED" },
      });
    });

    revalidatePayments(parsed.paymentId);
    return { ok: true, message: "Draft pembayaran dibatalkan." };
  } catch (error) {
    return handleActionError(error);
  }
}
