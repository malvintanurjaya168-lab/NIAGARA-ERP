"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import type { PaymentMethod } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth-guards";
import { ActionError, type ActionResult } from "@/lib/errors";
import { auditActor, writeAuditLog } from "@/lib/audit";
import {
  postJournal,
  requireMappedAccountId,
  resolveReceiptAccountId,
} from "@/lib/journal";
import { PAYMENT_METHODS } from "@/lib/constants";
import {
  depreciableBase,
  depreciationWindow,
  isPeriodEligible,
  monthlyDepreciation,
  periodDepreciationAmount,
  periodEndDate,
} from "@/lib/fixed-assets/engine";

const uuid = z.string().uuid();
const paymentMethodSchema = z.enum(
  PAYMENT_METHODS.map((method) => method.value) as [
    (typeof PAYMENT_METHODS)[number]["value"],
    ...(typeof PAYMENT_METHODS)[number]["value"][],
  ],
);
const money = z.coerce
  .number()
  .positive("Nilai harus lebih dari 0.")
  .max(1_000_000_000_000, "Nilai terlalu besar.");

const assetFieldsSchema = z.object({
  code: z.string().trim().min(1, "Kode aset wajib diisi.").max(30),
  name: z.string().trim().min(1, "Nama aset wajib diisi.").max(200),
  category: z.preprocess(
    (value) =>
      value === null || (typeof value === "string" && value.trim() === "")
        ? undefined
        : value,
    z.string().trim().max(60).optional(),
  ),
  acquisitionDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal perolehan tidak valid."),
  cost: money,
  salvageValue: z.coerce.number().min(0).max(1_000_000_000_000).default(0),
  usefulLifeMonths: z.coerce.number().int().min(1).max(600),
  paymentMethod: paymentMethodSchema,
  onCredit: z
    .preprocess(
      (value) => value === "on" || value === "true" || value === true,
      z.boolean(),
    )
    .default(false),
  notes: z.preprocess(
    (value) =>
      value === null || (typeof value === "string" && value.trim() === "")
        ? undefined
        : value,
    z.string().trim().max(500).optional(),
  ),
});

const createSchema = assetFieldsSchema;

const updateSchema = z.object({
  assetId: uuid,
  name: z.string().trim().min(1, "Nama aset wajib diisi.").max(200),
  category: z.preprocess(
    (value) =>
      value === null || (typeof value === "string" && value.trim() === "")
        ? undefined
        : value,
    z.string().trim().max(60).nullable().optional(),
  ),
  notes: z.preprocess(
    (value) =>
      value === null || (typeof value === "string" && value.trim() === "")
        ? undefined
        : value,
    z.string().trim().max(500).nullable().optional(),
  ),
});

const depreciateSchema = z.object({
  periodMonth: z.string().regex(/^\d{4}-\d{2}$/, "Periode tidak valid (YYYY-MM)."),
});

const disposeSchema = z.object({
  assetId: uuid,
  disposalDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal pelepasan tidak valid."),
  disposalProceeds: z.coerce.number().min(0).max(1_000_000_000_000),
  paymentMethod: paymentMethodSchema,
});

function parseForm<T extends z.ZodTypeAny>(schema: T, formData: FormData) {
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
  const fieldErrors: Record<string, string[]> = {};
  const source = error.flatten().fieldErrors as Record<string, string[] | undefined>;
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
  console.error("[fixed-assets action]", error);
  return {
    ok: false,
    error: "Terjadi kesalahan pada server. Silakan coba lagi.",
    code: "BUSINESS",
  };
}

function revalidateAssets(assetId?: string) {
  revalidatePath("/fixed-assets");
  revalidatePath("/journals");
  if (assetId) revalidatePath(`/fixed-assets/${assetId}`);
}

// ---------------------------------------------------------------------------
// Create — registers the asset AND posts the acquisition journal atomically.
// Credit side: ACCOUNTS_PAYABLE when onCredit, else the receipt-purpose
// account for the chosen payment method.
// ---------------------------------------------------------------------------

export async function createFixedAssetAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireActionUser("fixedassets.manage");
  let input;
  try {
    input = parseForm(createSchema, formData);
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  const cost = new Prisma.Decimal(input.cost);
  const salvage = new Prisma.Decimal(input.salvageValue);
  if (salvage.gte(cost)) {
    return {
      ok: false,
      error: "Nilai residu harus lebih kecil dari harga perolehan.",
      code: "VALIDATION",
    };
  }
  const monthly = monthlyDepreciation(cost, salvage, input.usefulLifeMonths);
  if (monthly.isZero()) {
    return {
      ok: false,
      error: "Nilai penyusutan bulanan adalah nol — periksa harga, residu, dan umur ekonomis.",
      code: "VALIDATION",
    };
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.fixedAsset.findFirst({
        where: { companyId: user.companyId, code: input.code },
        select: { id: true },
      });
      if (existing) {
        throw new ActionError(`Kode aset "${input.code}" sudah digunakan.`, "CONFLICT");
      }

      const asset = await tx.fixedAsset.create({
        data: {
          companyId: user.companyId,
          code: input.code,
          name: input.name,
          category: input.category ?? null,
          acquisitionDate: new Date(`${input.acquisitionDate}T00:00:00.000Z`),
          cost,
          salvageValue: salvage,
          usefulLifeMonths: input.usefulLifeMonths,
          monthlyDepreciation: monthly,
          paymentMethod: input.onCredit ? null : (input.paymentMethod as PaymentMethod),
          onCredit: input.onCredit,
          notes: input.notes ?? null,
          createdById: user.id,
        },
        select: { id: true, code: true, name: true, cost: true, acquisitionDate: true },
      });

      const assetAccountId = await requireMappedAccountId(tx, user.companyId, "FIXED_ASSET");
      const creditAccountId = input.onCredit
        ? await requireMappedAccountId(tx, user.companyId, "ACCOUNTS_PAYABLE")
        : await resolveReceiptAccountId(tx, user.companyId, input.paymentMethod as PaymentMethod);

      await postJournal(tx, {
        companyId: user.companyId,
        sourceType: "FIXED_ASSET",
        sourceId: asset.id,
        entryDate: asset.acquisitionDate,
        description: `Perolehan aset tetap ${asset.code} — ${asset.name}`,
        memo: input.notes ?? undefined,
        createdById: user.id,
        lines: [
          { accountId: assetAccountId, debit: cost },
          { accountId: creditAccountId, credit: cost },
        ],
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CREATE",
        entityType: "FixedAsset",
        entityId: asset.id,
        description: `Aset tetap ${asset.code} "${asset.name}" dibuat (cost ${cost.toString()}).`,
        after: {
          code: asset.code,
          name: asset.name,
          cost: cost.toString(),
          salvageValue: salvage.toString(),
          usefulLifeMonths: input.usefulLifeMonths,
          monthlyDepreciation: monthly.toString(),
        },
      });

      return asset;
    });

    revalidateAssets(result.id);
    return { ok: true, id: result.id, message: `Aset ${result.code} berhasil dibuat.` };
  } catch (error) {
    return handleActionError(error);
  }
}

// ---------------------------------------------------------------------------
// Update — descriptive fields only. Financial terms are immutable once the
// acquisition journal exists (they would desync posted history).
// ---------------------------------------------------------------------------

export async function updateFixedAssetAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireActionUser("fixedassets.manage");
  let input;
  try {
    input = parseForm(updateSchema, formData);
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    await prisma.$transaction(async (tx) => {
      const asset = await tx.fixedAsset.findFirst({
        where: { companyId: user.companyId, id: input.assetId },
        select: { id: true, code: true, name: true, status: true },
      });
      if (!asset) throw new ActionError("Aset tidak ditemukan.", "NOT_FOUND");
      if (asset.status === "DISPOSED") {
        throw new ActionError("Aset yang sudah dilepas tidak dapat diubah.", "BUSINESS");
      }

      await tx.fixedAsset.update({
        where: { id: asset.id },
        data: {
          name: input.name,
          category: input.category ?? null,
          notes: input.notes ?? null,
        },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "FixedAsset",
        entityId: asset.id,
        description: `Aset ${asset.code} diperbarui.`,
        before: { name: asset.name },
        after: { name: input.name, category: input.category ?? null },
      });
    });
    revalidateAssets(input.assetId);
    return { ok: true, message: "Aset diperbarui." };
  } catch (error) {
    return handleActionError(error);
  }
}

// ---------------------------------------------------------------------------
// Depreciation run — posts one period for every eligible asset in a single
// transaction. Idempotent: the (asset, period) unique row plus the journal
// source uniqueness make re-runs safe; existing rows are skipped.
// ---------------------------------------------------------------------------

export async function runDepreciationAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireActionUser("fixedassets.manage");
  let input;
  try {
    input = parseForm(depreciateSchema, formData);
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }
  const periodMonth = input.periodMonth;
  const entryDate = periodEndDate(periodMonth);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const assets = await tx.fixedAsset.findMany({
        where: { companyId: user.companyId, status: { in: ["ACTIVE", "FULLY_DEPRECIATED"] } },
        orderBy: { code: "asc" },
      });

      let posted = 0;
      let skipped = 0;
      const expenseAccountId = await requireMappedAccountId(tx, user.companyId, "DEPRECIATION_EXPENSE");
      const accumAccountId = await requireMappedAccountId(tx, user.companyId, "ACCUMULATED_DEPRECIATION");

      for (const asset of assets) {
        const acquisitionMonth = `${asset.acquisitionDate.getUTCFullYear()}-${String(
          asset.acquisitionDate.getUTCMonth() + 1,
        ).padStart(2, "0")}`;
        const window = depreciationWindow(acquisitionMonth, asset.usefulLifeMonths);
        const isFinalPeriod = window?.last === periodMonth;
        const remaining = depreciableBase(asset.cost, asset.salvageValue).minus(
          asset.accumulatedDepreciation,
        );
        const amount = isFinalPeriod
          ? remaining.lt(0)
            ? new Prisma.Decimal(0)
            : remaining
          : periodDepreciationAmount(asset, asset.monthlyDepreciation);
        if (
          amount.isZero() ||
          asset.status !== "ACTIVE" ||
          !isPeriodEligible(periodMonth, asset.acquisitionDate, asset.usefulLifeMonths)
        ) {
          skipped += 1;
          continue;
        }
        const existing = await tx.fixedAssetDepreciation.findFirst({
          where: {
            companyId: user.companyId,
            fixedAssetId: asset.id,
            periodMonth,
          },
          select: { id: true },
        });
        if (existing) {
          skipped += 1;
          continue;
        }

        const row = await tx.fixedAssetDepreciation.create({
          data: {
            companyId: user.companyId,
            fixedAssetId: asset.id,
            periodMonth,
            amount,
            entryDate,
            postedById: user.id,
          },
          select: { id: true },
        });

        await postJournal(tx, {
          companyId: user.companyId,
          sourceType: "FIXED_ASSET_DEPRECIATION",
          sourceId: row.id,
          entryDate,
          description: `Penyusutan ${periodMonth} — ${asset.code} ${asset.name}`,
          createdById: user.id,
          lines: [
            { accountId: expenseAccountId, debit: amount },
            { accountId: accumAccountId, credit: amount },
          ],
        });

        const newAccumulated = asset.accumulatedDepreciation.plus(amount);
        const base = depreciableBase(asset.cost, asset.salvageValue);
        await tx.fixedAsset.update({
          where: { id: asset.id },
          data: {
            accumulatedDepreciation: newAccumulated,
            status: newAccumulated.gte(base) ? "FULLY_DEPRECIATED" : "ACTIVE",
          },
        });

        await writeAuditLog(tx, user.companyId, auditActor(user), {
          action: "POST",
          entityType: "FixedAssetDepreciation",
          entityId: row.id,
          description: `Penyusutan periode ${periodMonth} untuk ${asset.code} sebesar ${amount.toString()}.`,
          after: { periodMonth, amount: amount.toString(), fixedAssetId: asset.id },
        });
        posted += 1;
      }

      return { posted, skipped };
    });

    revalidateAssets();
    return {
      ok: true,
      message: `Penyusutan ${periodMonth}: ${result.posted} aset diposting, ${result.skipped} dilewati.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

// ---------------------------------------------------------------------------
// Disposal — writes the asset off at proceeds value. Gain/loss = proceeds -
// netBookValue is posted to the mapped disposal accounts; the asset keeps
// its full history and becomes read-only (status DISPOSED).
// ---------------------------------------------------------------------------

export async function disposeFixedAssetAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireActionUser("fixedassets.manage");
  let input;
  try {
    input = parseForm(disposeSchema, formData);
  } catch (error) {
    if (error instanceof z.ZodError) return validationError(error);
    throw error;
  }

  try {
    const asset = await prisma.$transaction(async (tx) => {
      const found = await tx.fixedAsset.findFirst({
        where: { companyId: user.companyId, id: input.assetId },
        select: {
          id: true, code: true, name: true, cost: true,
          accumulatedDepreciation: true, status: true,
        },
      });
      if (!found) throw new ActionError("Aset tidak ditemukan.", "NOT_FOUND");
      if (found.status === "DISPOSED") {
        throw new ActionError("Aset sudah dilepas sebelumnya.", "BUSINESS");
      }

      const proceeds = new Prisma.Decimal(input.disposalProceeds);
      const netBookValue = found.cost.minus(found.accumulatedDepreciation);
      const gainLoss = proceeds.minus(netBookValue);
      const lines: { accountId: string; debit?: Prisma.Decimal; credit?: Prisma.Decimal }[] = [];

      const assetAccountId = await requireMappedAccountId(tx, user.companyId, "FIXED_ASSET");
      const accumAccountId = await requireMappedAccountId(tx, user.companyId, "ACCUMULATED_DEPRECIATION");
      lines.push({ accountId: assetAccountId, credit: found.cost });
      if (found.accumulatedDepreciation.gt(0)) {
        lines.push({ accountId: accumAccountId, debit: found.accumulatedDepreciation });
      }
      if (proceeds.gt(0)) {
        const receiptAccountId = await resolveReceiptAccountId(
          tx, user.companyId, input.paymentMethod as PaymentMethod,
        );
        lines.push({ accountId: receiptAccountId, debit: proceeds });
      }
      if (gainLoss.gt(0)) {
        const gainAccountId = await requireMappedAccountId(tx, user.companyId, "DISPOSAL_GAIN");
        lines.push({ accountId: gainAccountId, credit: gainLoss });
      } else if (gainLoss.lt(0)) {
        const lossAccountId = await requireMappedAccountId(tx, user.companyId, "DISPOSAL_LOSS");
        lines.push({ accountId: lossAccountId, debit: gainLoss.negated() });
      }

      await postJournal(tx, {
        companyId: user.companyId,
        sourceType: "FIXED_ASSET_DISPOSAL",
        sourceId: found.id,
        entryDate: new Date(`${input.disposalDate}T00:00:00.000Z`),
        description: `Pelepasan aset ${found.code} — ${found.name}`,
        createdById: user.id,
        lines,
      });

      await tx.fixedAsset.update({
        where: { id: found.id },
        data: {
          status: "DISPOSED",
          disposedAt: new Date(),
          disposalDate: new Date(`${input.disposalDate}T00:00:00.000Z`),
          disposalProceeds: proceeds,
        },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "VOID",
        entityType: "FixedAsset",
        entityId: found.id,
        description: `Aset ${found.code} dilepas dengan proceeds ${proceeds.toString()} (NBV ${netBookValue.toString()}, ${gainLoss.gte(0) ? "laba" : "rugi"} ${gainLoss.abs().toString()}).`,
        after: {
          disposalDate: input.disposalDate,
          disposalProceeds: proceeds.toString(),
          netBookValue: netBookValue.toString(),
          gainLoss: gainLoss.toString(),
        },
      });

      return found;
    });

    revalidateAssets(asset.id);
    return { ok: true, message: `Aset ${asset.code} berhasil dilepas.` };
  } catch (error) {
    return handleActionError(error);
  }
}
