"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth-guards";
import { ActionError, type ActionResult } from "@/lib/errors";
import { todayKey } from "@/lib/periods";
import { applyStockDelta, lockWarehouseKeys } from "@/lib/stock";
import { auditActor, writeAuditLog } from "@/lib/audit";
import { recordCostInbound } from "@/lib/costing";
import {
  postJournal,
  requireMappedAccountId,
  roundMoney,
} from "@/lib/journal";
import { requireTaxAccount } from "@/lib/tax/accounts";
import {
  resolveUnit,
  toBaseQuantity,
  type UnitLike,
} from "@/lib/units";

const purchaseItemSchema = z.object({
  productId: z.string().uuid("Produk tidak valid."),
  quantity: z.coerce
    .number()
    .positive("Jumlah harus lebih dari 0.")
    .max(1_000_000, "Jumlah terlalu besar."),
  unitId: z.preprocess(
    (value) =>
      value === null ||
      (typeof value === "string" &&
        (value.trim() === "" || value === "base" || value === "none"))
        ? undefined
        : value,
    z.string().uuid("Satuan tidak valid.").optional(),
  ),
  purchasePrice: z.coerce
    .number()
    .min(0, "Harga beli tidak boleh negatif.")
    .max(1_000_000_000_000, "Harga beli terlalu besar."),
});

const purchaseFieldsSchema = z.object({
  supplierId: z.string().uuid("Pemasok tidak valid."),
  warehouseId: z.string().uuid("Gudang tidak valid."),
  note: z.preprocess(
    (value) =>
      value === null ||
      (typeof value === "string" && value.trim() === "")
        ? undefined
        : value,
    z.string().trim().max(500, "Catatan maksimal 500 karakter.").optional(),
  ),
  expectedAt: z.preprocess(
    (value) =>
      value === null ||
      (typeof value === "string" && value.trim() === "")
        ? undefined
        : value,
    z
      .string()
      .refine((value) => !Number.isNaN(Date.parse(value)), "Tanggal tidak valid.")
      .optional(),
  ),
  items: z
    .array(purchaseItemSchema)
    .min(1, "Minimal satu produk diperlukan.")
    .max(100, "Terlalu banyak produk dalam satu pembelian."),
});

const idSchema = z.object({
  purchaseId: z.string().uuid("Pembelian tidak valid."),
});

const receiveItemSchema = z.object({
  purchaseItemId: z.string().uuid("Item pembelian tidak valid."),
  quantity: z.coerce
    .number()
    .positive("Jumlah terima harus lebih dari 0.")
    .max(1_000_000, "Jumlah terlalu besar."),
});

const receiveSchema = z.object({
  purchaseId: z.string().uuid("Pembelian tidak valid."),
  clientRequestId: z.string().uuid("Permintaan penerimaan tidak valid."),
  note: z.preprocess(
    (value) =>
      value === null ||
      (typeof value === "string" && value.trim() === "")
        ? undefined
        : value,
    z.string().trim().max(500, "Catatan maksimal 500 karakter.").optional(),
  ),
  items: z
    .array(receiveItemSchema)
    .min(1, "Minimal satu item diperlukan.")
    .max(100, "Terlalu banyak item dalam satu penerimaan."),
  inputVatAmount: z.coerce.number().min(0).max(1_000_000_000_000).optional(),
  vatRecoverable: z.boolean().optional(),
  taxInvoiceNumber: z.preprocess(
    (value) =>
      value === null || (typeof value === "string" && value.trim() === "")
        ? undefined
        : value,
    z.string().trim().max(60).optional(),
  ),
  taxInvoiceDate: z.preprocess(
    (value) =>
      value === null || (typeof value === "string" && value.trim() === "")
        ? undefined
        : value,
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal faktur pajak tidak valid.").optional(),
  ),
});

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
  console.error("[purchases action]", error);
  return {
    ok: false,
    error: "Terjadi kesalahan pada server. Silakan coba lagi.",
    code: "BUSINESS",
  };
}

function revalidatePurchases(purchaseId?: string) {
  revalidatePath("/purchases");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  if (purchaseId) revalidatePath(`/purchases/${purchaseId}`);
}

async function nextPurchaseNumber(
  tx: Prisma.TransactionClient,
  companyId: string,
): Promise<string> {
  const prefix = `PO-${todayKey().replaceAll("-", "")}`;
  const last = await tx.purchase.findFirst({
    where: { companyId, purchaseNumber: { startsWith: prefix } },
    orderBy: { purchaseNumber: "desc" },
    select: { purchaseNumber: true },
  });

  let sequence = 1;
  if (last) {
    const parsed = Number.parseInt(
      last.purchaseNumber.slice(last.purchaseNumber.lastIndexOf("-") + 1),
      10,
    );
    if (Number.isFinite(parsed) && parsed >= 0) sequence = parsed + 1;
  }

  return `${prefix}-${String(sequence).padStart(4, "0")}`;
}

async function nextReceiptNumber(
  tx: Prisma.TransactionClient,
  companyId: string,
): Promise<string> {
  const prefix = `RCV-${todayKey().replaceAll("-", "")}`;
  const last = await tx.purchaseReceipt.findFirst({
    where: { companyId, receiptNumber: { startsWith: prefix } },
    orderBy: { receiptNumber: "desc" },
    select: { receiptNumber: true },
  });

  let sequence = 1;
  if (last) {
    const parsed = Number.parseInt(
      last.receiptNumber.slice(last.receiptNumber.lastIndexOf("-") + 1),
      10,
    );
    if (Number.isFinite(parsed) && parsed >= 0) sequence = parsed + 1;
  }

  return `${prefix}-${String(sequence).padStart(4, "0")}`;
}

/**
 * Validate supplier/warehouse/products/units and convert each line into
 * base-unit quantities with price snapshots. Returns null-free lines or
 * throws ActionError.
 */
async function resolvePurchaseLines(
  tx: Prisma.TransactionClient,
  companyId: string,
  rawItems: { productId: string; quantity: number; unitId?: string; purchasePrice: number }[],
): Promise<
  {
    productId: string;
    enteredQuantity: Prisma.Decimal;
    unitLabel: string;
    factor: Prisma.Decimal;
    baseQuantity: Prisma.Decimal;
    purchasePrice: Prisma.Decimal;
    baseUnitPrice: Prisma.Decimal;
    lineTotal: Prisma.Decimal;
  }[]
> {
  const productIds = [...new Set(rawItems.map((item) => item.productId))];
  if (productIds.length !== rawItems.length) {
    throw new ActionError(
      "Produk yang sama tidak boleh muncul lebih dari satu kali. Gabungkan jumlahnya.",
      "VALIDATION",
    );
  }

  const products = await tx.product.findMany({
    where: { companyId, isActive: true, id: { in: productIds } },
    select: {
      id: true,
      unit: true,
      productUnits: {
        where: { isActive: true },
        select: {
          id: true,
          unit: true,
          conversionFactor: true,
          sellingPriceOverride: true,
          isActive: true,
          sortOrder: true,
        },
      },
    },
  });
  if (products.length !== productIds.length) {
    throw new ActionError(
      "Salah satu produk tidak ditemukan atau sudah nonaktif.",
      "NOT_FOUND",
    );
  }
  const productMap = new Map(products.map((product) => [product.id, product]));

  return rawItems.map((item) => {
    const product = productMap.get(item.productId);
    const unit = product
      ? resolveUnit(product.unit, product.productUnits as UnitLike[], item.unitId)
      : null;
    const quantity = new Prisma.Decimal(item.quantity);
    const baseQuantity = unit ? toBaseQuantity(quantity, unit.factor) : null;
    if (!unit || baseQuantity === null || baseQuantity.lte(0)) {
      throw new ActionError(
        baseQuantity === null && unit
          ? "Jumlah tidak dapat dikonversi tepat ke satuan dasar."
          : "Satuan tidak ditemukan atau sudah nonaktif.",
        "VALIDATION",
      );
    }
    const purchasePrice = new Prisma.Decimal(item.purchasePrice);
    const baseUnitPrice = purchasePrice
      .div(unit.factor)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const lineTotal = quantity
      .mul(purchasePrice)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    return {
      productId: item.productId,
      enteredQuantity: quantity,
      unitLabel: unit.label,
      factor: unit.factor,
      baseQuantity,
      purchasePrice,
      baseUnitPrice,
      lineTotal,
    };
  });
}

async function assertPurchaseParties(
  tx: Prisma.TransactionClient,
  companyId: string,
  supplierId: string,
  warehouseId: string,
) {
  const supplier = await tx.businessPartner.findFirst({
    where: { id: supplierId, companyId },
    select: { id: true, isActive: true, partnerType: true },
  });
  if (!supplier) {
    throw new ActionError("Pemasok tidak ditemukan.", "NOT_FOUND");
  }
  if (!supplier.isActive) {
    throw new ActionError("Pemasok sudah nonaktif.", "BUSINESS");
  }
  if (supplier.partnerType === "CUSTOMER") {
    throw new ActionError(
      "Mitra ini bukan pemasok. Pilih mitra bertipe Pemasok atau Keduanya.",
      "VALIDATION",
    );
  }

  const warehouse = await tx.warehouse.findFirst({
    where: { id: warehouseId, companyId, isActive: true },
    select: { id: true },
  });
  if (!warehouse) {
    throw new ActionError(
      "Gudang tidak ditemukan atau sudah nonaktif.",
      "NOT_FOUND",
    );
  }
}

export async function createPurchaseAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("purchases.manage");

    let rawItems: unknown;
    try {
      rawItems = JSON.parse(String(formData.get("items") ?? "[]"));
    } catch {
      return { ok: false, error: "Data produk pembelian tidak valid." };
    }

    const parsed = purchaseFieldsSchema.safeParse({
      supplierId: formData.get("supplierId"),
      warehouseId: formData.get("warehouseId"),
      note: formData.get("note"),
      expectedAt: formData.get("expectedAt"),
      items: rawItems,
    });
    if (!parsed.success) return validationError(parsed.error);

    const data = parsed.data;

    let purchase: { id: string; purchaseNumber: string } | null = null;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        purchase = await prisma.$transaction(async (tx) => {
          await assertPurchaseParties(
            tx,
            user.companyId,
            data.supplierId,
            data.warehouseId,
          );

          const lines = await resolvePurchaseLines(
            tx,
            user.companyId,
            data.items,
          );

          const purchaseNumber = await nextPurchaseNumber(
            tx,
            user.companyId,
          );

          const totalAmount = lines
            .reduce((sum, line) => sum.add(line.lineTotal), new Prisma.Decimal(0))
            .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

          const created = await tx.purchase.create({
            data: {
              companyId: user.companyId,
              purchaseNumber,
              supplierId: data.supplierId,
              warehouseId: data.warehouseId,
              status: "DRAFT",
              note: data.note || null,
              expectedAt: data.expectedAt ? new Date(data.expectedAt) : null,
              createdById: user.id,
              totalAmount,
              items: {
                create: lines.map((line) => ({
                  companyId: user.companyId,
                  productId: line.productId,
                  enteredQuantity: line.enteredQuantity,
                  unitSnapshot: line.unitLabel,
                  conversionFactorSnapshot: line.factor,
                  baseQuantity: line.baseQuantity,
                  purchasePrice: line.purchasePrice,
                  baseUnitPrice: line.baseUnitPrice,
                  lineTotal: line.lineTotal,
                })),
              },
            },
            select: { id: true, purchaseNumber: true },
          });

          await writeAuditLog(tx, user.companyId, auditActor(user), {
            action: "CREATE",
            entityType: "Purchase",
            entityId: created.id,
            description: `Draft pembelian ${created.purchaseNumber} dibuat.`,
            after: {
              purchaseNumber: created.purchaseNumber,
              supplierId: data.supplierId,
              warehouseId: data.warehouseId,
              status: "DRAFT",
              note: data.note || null,
              expectedAt: data.expectedAt ?? null,
              totalAmount: Number(totalAmount),
              items: lines.map((line) => ({
                productId: line.productId,
                unit: line.unitLabel,
                enteredQuantity: Number(line.enteredQuantity),
                baseQuantity: Number(line.baseQuantity),
                purchasePrice: Number(line.purchasePrice),
                lineTotal: Number(line.lineTotal),
              })),
            },
          });

          return created;
        });
        break;
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          continue;
        }
        throw error;
      }
    }

    if (!purchase) {
      throw new ActionError(
        "Gagal membuat nomor pembelian. Silakan coba lagi.",
        "CONFLICT",
      );
    }

    revalidatePurchases(purchase.id);
    return {
      ok: true,
      id: purchase.id,
      message: `Draft pembelian ${purchase.purchaseNumber} dibuat.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updatePurchaseAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("purchases.manage");

    const parsedId = idSchema.safeParse({ purchaseId: formData.get("purchaseId") });
    if (!parsedId.success) return validationError(parsedId.error);
    const { purchaseId } = parsedId.data;

    let rawItems: unknown;
    try {
      rawItems = JSON.parse(String(formData.get("items") ?? "[]"));
    } catch {
      return { ok: false, error: "Data produk pembelian tidak valid." };
    }

    const parsed = purchaseFieldsSchema.safeParse({
      supplierId: formData.get("supplierId"),
      warehouseId: formData.get("warehouseId"),
      note: formData.get("note"),
      expectedAt: formData.get("expectedAt"),
      items: rawItems,
    });
    if (!parsed.success) return validationError(parsed.error);

    const data = parsed.data;

    await prisma.$transaction(async (tx) => {
      const existing = await tx.purchase.findFirst({
        where: { id: purchaseId, companyId: user.companyId },
        select: {
          id: true,
          status: true,
          purchaseNumber: true,
          supplierId: true,
          warehouseId: true,
          note: true,
          expectedAt: true,
          totalAmount: true,
        },
      });
      if (!existing) {
        throw new ActionError("Pembelian tidak ditemukan.", "NOT_FOUND");
      }
      if (existing.status !== "DRAFT") {
        throw new ActionError(
          existing.status === "CANCELLED"
            ? "Pembelian yang dibatalkan tidak dapat diubah."
            : "Hanya draft pembelian yang dapat diubah.",
          "CONFLICT",
        );
      }

      await assertPurchaseParties(
        tx,
        user.companyId,
        data.supplierId,
        data.warehouseId,
      );

      const lines = await resolvePurchaseLines(tx, user.companyId, data.items);

      const totalAmount = lines
        .reduce((sum, line) => sum.add(line.lineTotal), new Prisma.Decimal(0))
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

      await tx.purchase.update({
        where: { id: purchaseId },
        data: {
          supplierId: data.supplierId,
          warehouseId: data.warehouseId,
          note: data.note || null,
          expectedAt: data.expectedAt ? new Date(data.expectedAt) : null,
          totalAmount,
        },
      });

      await tx.purchaseItem.deleteMany({
        where: { companyId: user.companyId, purchaseId },
      });
      await tx.purchaseItem.createMany({
        data: lines.map((line) => ({
          companyId: user.companyId,
          purchaseId,
          productId: line.productId,
          enteredQuantity: line.enteredQuantity,
          unitSnapshot: line.unitLabel,
          conversionFactorSnapshot: line.factor,
          baseQuantity: line.baseQuantity,
          purchasePrice: line.purchasePrice,
          baseUnitPrice: line.baseUnitPrice,
          lineTotal: line.lineTotal,
        })),
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "Purchase",
        entityId: purchaseId,
        description: `Draft pembelian ${existing.purchaseNumber} diperbarui.`,
        before: {
          supplierId: existing.supplierId,
          warehouseId: existing.warehouseId,
          note: existing.note,
          expectedAt: existing.expectedAt,
          totalAmount: Number(existing.totalAmount),
        },
        after: {
          supplierId: data.supplierId,
          warehouseId: data.warehouseId,
          note: data.note || null,
          expectedAt: data.expectedAt ?? null,
          totalAmount: Number(totalAmount),
          items: lines.map((line) => ({
            productId: line.productId,
            unit: line.unitLabel,
            enteredQuantity: Number(line.enteredQuantity),
            baseQuantity: Number(line.baseQuantity),
            purchasePrice: Number(line.purchasePrice),
            lineTotal: Number(line.lineTotal),
          })),
        },
        metadata: { purchaseNumber: existing.purchaseNumber },
      });
    });

    revalidatePurchases(purchaseId);
    return { ok: true, message: "Draft pembelian diperbarui." };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function submitPurchaseAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("purchases.manage");
    const parsed = idSchema.safeParse({ purchaseId: formData.get("purchaseId") });
    if (!parsed.success) return validationError(parsed.error);

    const { purchaseId } = parsed.data;

    await prisma.$transaction(async (tx) => {
      const existing = await tx.purchase.findFirst({
        where: { id: purchaseId, companyId: user.companyId },
        select: { id: true, status: true, purchaseNumber: true },
      });
      if (!existing) {
        throw new ActionError("Pembelian tidak ditemukan.", "NOT_FOUND");
      }

      const result = await tx.purchase.updateMany({
        where: {
          id: purchaseId,
          companyId: user.companyId,
          status: "DRAFT",
        },
        data: { status: "ORDERED", orderedAt: new Date() },
      });

      if (result.count === 0) {
        throw new ActionError(
          existing.status === "CANCELLED"
            ? "Pembelian yang dibatalkan tidak dapat dikirim."
            : existing.status === "DRAFT"
              ? "Gagal mengubah status pembelian. Coba lagi."
              : "Hanya draft pembelian yang dapat dikirim sebagai pesanan.",
          "CONFLICT",
        );
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "SUBMIT",
        entityType: "Purchase",
        entityId: purchaseId,
        description: `Pesanan pembelian ${existing.purchaseNumber} dikirim.`,
        before: { status: "DRAFT" },
        after: { status: "ORDERED" },
        metadata: { purchaseNumber: existing.purchaseNumber },
      });
    });

    revalidatePurchases(purchaseId);
    return { ok: true, message: "Pesanan pembelian dikirim." };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function cancelPurchaseAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("purchases.manage");
    const parsed = idSchema.safeParse({ purchaseId: formData.get("purchaseId") });
    if (!parsed.success) return validationError(parsed.error);

    const { purchaseId } = parsed.data;

    await prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.findFirst({
        where: { id: purchaseId, companyId: user.companyId },
        select: {
          id: true,
          status: true,
          purchaseNumber: true,
          items: {
            select: { receivedBaseQuantity: true },
          },
          _count: { select: { receipts: true } },
        },
      });
      if (!purchase) {
        throw new ActionError("Pembelian tidak ditemukan.", "NOT_FOUND");
      }
      if (purchase.status === "CANCELLED") {
        throw new ActionError("Pembelian ini sudah dibatalkan.", "CONFLICT");
      }
      if (purchase.status === "RECEIVED" || purchase.status === "PARTIALLY_RECEIVED") {
        throw new ActionError(
          "Pembelian yang sudah menerima barang tidak dapat dibatalkan. Gunakan retur untuk koreksi.",
          "CONFLICT",
        );
      }
      const hasReceipts =
        purchase._count.receipts > 0 ||
        purchase.items.some((item) => item.receivedBaseQuantity.gt(0));
      if (hasReceipts) {
        throw new ActionError(
          "Pembelian dengan barang yang sudah diterima tidak dapat dibatalkan.",
          "CONFLICT",
        );
      }

      const claimed = await tx.purchase.updateMany({
        where: {
          id: purchaseId,
          companyId: user.companyId,
          status: { in: ["DRAFT", "ORDERED"] },
        },
        data: { status: "CANCELLED", cancelledAt: new Date() },
      });
      if (claimed.count === 0) {
        throw new ActionError(
          "Status pembelian berubah. Muat ulang halaman dan coba lagi.",
          "CONFLICT",
        );
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CANCEL",
        entityType: "Purchase",
        entityId: purchaseId,
        description: `Pembelian ${purchase.purchaseNumber} dibatalkan.`,
        before: { status: purchase.status },
        after: { status: "CANCELLED" },
        metadata: { purchaseNumber: purchase.purchaseNumber },
      });

      return purchase;
    });

    revalidatePurchases(purchaseId);
    return { ok: true, message: "Pembelian dibatalkan." };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function receivePurchaseAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("purchases.manage");

    let rawItems: unknown;
    try {
      rawItems = JSON.parse(String(formData.get("items") ?? "[]"));
    } catch {
      return { ok: false, error: "Data penerimaan tidak valid." };
    }

    const parsed = receiveSchema.safeParse({
      purchaseId: formData.get("purchaseId"),
      clientRequestId: formData.get("clientRequestId"),
      note: formData.get("note"),
      items: rawItems,
      inputVatAmount: formData.get("inputVatAmount") || undefined,
      vatRecoverable:
        formData.get("vatRecoverable") === "on" ||
        formData.get("vatRecoverable") === "true",
      taxInvoiceNumber: formData.get("taxInvoiceNumber"),
      taxInvoiceDate: formData.get("taxInvoiceDate"),
    });
    if (!parsed.success) return validationError(parsed.error);

    const data = parsed.data;

    // Idempotency: a repeated submission with the same clientRequestId returns
    // the original receipt instead of double-receiving stock.
    const existing = await prisma.purchaseReceipt.findFirst({
      where: { companyId: user.companyId, clientRequestId: data.clientRequestId },
      select: { id: true, receiptNumber: true, purchaseId: true },
    });
    if (existing) {
      return {
        ok: true,
        id: existing.purchaseId,
        message: `Penerimaan ${existing.receiptNumber} sudah tercatat sebelumnya.`,
      };
    }

    // Merge duplicate item lines (same purchase item entered twice).
    const merged = new Map<string, Prisma.Decimal>();
    for (const item of data.items) {
      const qty = new Prisma.Decimal(item.quantity);
      const existingQty = merged.get(item.purchaseItemId);
      merged.set(
        item.purchaseItemId,
        existingQty ? existingQty.add(qty) : qty,
      );
    }
    const receiveLines = [...merged.entries()]
      .map(([purchaseItemId, quantity]) => ({ purchaseItemId, quantity }))
      .sort((a, b) => a.purchaseItemId.localeCompare(b.purchaseItemId));

    let receipt: { id: string; receiptNumber: string; purchaseId: string } | null =
      null;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        receipt = await prisma.$transaction(async (tx) => {
          const purchase = await tx.purchase.findFirst({
            where: { id: data.purchaseId, companyId: user.companyId },
            select: {
              id: true,
              status: true,
              warehouseId: true,
              supplierId: true,
              purchaseNumber: true,
              items: {
                select: {
                  id: true,
                  productId: true,
                  baseQuantity: true,
                  receivedBaseQuantity: true,
                  conversionFactorSnapshot: true,
                  unitSnapshot: true,
                  baseUnitPrice: true,
                  product: {
                    select: { id: true, isActive: true, unit: true },
                  },
                },
              },
            },
          });
          if (!purchase) {
            throw new ActionError("Pembelian tidak ditemukan.", "NOT_FOUND");
          }
          await lockWarehouseKeys(tx, user.companyId, [purchase.warehouseId]);
          if (purchase.status !== "ORDERED" && purchase.status !== "PARTIALLY_RECEIVED") {
            throw new ActionError(
              purchase.status === "RECEIVED"
                ? "Pembelian ini sudah diterima lengkap."
                : purchase.status === "DRAFT"
                  ? "Kirim pembelian sebagai pesanan terlebih dahulu sebelum menerima barang."
                  : "Pembelian yang dibatalkan tidak dapat menerima barang.",
              "CONFLICT",
            );
          }

          const supplier = await tx.businessPartner.findFirst({
            where: { id: purchase.supplierId, companyId: user.companyId },
            select: { isActive: true },
          });
          if (!supplier?.isActive) {
            throw new ActionError(
              "Pemasok tidak aktif. Perbarui data pemasok terlebih dahulu.",
              "BUSINESS",
            );
          }
          const warehouse = await tx.warehouse.findFirst({
            where: {
              id: purchase.warehouseId,
              companyId: user.companyId,
              isActive: true,
            },
            select: { id: true },
          });
          if (!warehouse) {
            throw new ActionError(
              "Gudang tujuan tidak aktif. Perbarui pembelian terlebih dahulu.",
              "BUSINESS",
            );
          }

          const itemMap = new Map(purchase.items.map((item) => [item.id, item]));

          // Validate every line against the stored snapshots BEFORE writing.
          const validated = receiveLines.map((line) => {
            const item = itemMap.get(line.purchaseItemId);
            if (!item) {
              throw new ActionError(
                "Item pembelian tidak ditemukan pada pesanan ini.",
                "NOT_FOUND",
              );
            }
            if (!item.product.isActive) {
              throw new ActionError(
                "Produk sudah nonaktif dan tidak dapat menerima barang.",
                "BUSINESS",
              );
            }
            const baseQuantity = toBaseQuantity(
              line.quantity,
              item.conversionFactorSnapshot,
            );
            if (baseQuantity === null || baseQuantity.lte(0)) {
              throw new ActionError(
                "Jumlah terima tidak dapat dikonversi tepat ke satuan dasar.",
                "VALIDATION",
              );
            }
            const remaining = item.baseQuantity.sub(item.receivedBaseQuantity);
            const newReceived = item.receivedBaseQuantity.add(baseQuantity);
            if (newReceived.gt(item.baseQuantity)) {
              throw new ActionError(
                `Jumlah terima melebihi sisa pesanan (${remaining.toString()} ${item.product.unit}).`,
                "BUSINESS",
              );
            }
            return { line, item, baseQuantity, newReceived };
          });

          const receiptNumber = await nextReceiptNumber(
            tx,
            user.companyId,
          );

          const created = await tx.purchaseReceipt.create({
            data: {
              companyId: user.companyId,
              purchaseId: purchase.id,
              receiptNumber,
              receivedById: user.id,
              note: data.note || null,
              clientRequestId: data.clientRequestId,
              inputVatAmount: new Prisma.Decimal(data.inputVatAmount ?? 0),
              vatRecoverable: data.vatRecoverable === true,
              taxInvoiceNumber: data.taxInvoiceNumber || null,
              taxInvoiceDate: data.taxInvoiceDate ? new Date(`${data.taxInvoiceDate}T00:00:00.000Z`) : null,
              items: {
                create: validated.map(({ line, item, baseQuantity }) => ({
                  companyId: user.companyId,
                  purchaseId: purchase.id,
                  purchaseItemId: item.id,
                  enteredQuantity: line.quantity,
                  unitSnapshot: item.unitSnapshot,
                  conversionFactorSnapshot: item.conversionFactorSnapshot,
                  baseQuantity,
                })),
              },
            },
            select: {
              id: true,
              receiptNumber: true,
              purchaseId: true,
              inputVatAmount: true,
              vatRecoverable: true,
            },
          });

          const reason = `Penerimaan ${receiptNumber} (${purchase.purchaseNumber})`;

          // Deterministic order keeps concurrent receipts deadlock-free.
          for (const { item, baseQuantity } of validated) {
            // Optimistic lock: only succeeds if receivedBaseQuantity still
            // equals the value read above, preventing over-receipt races.
            const claimed = await tx.purchaseItem.updateMany({
              where: {
                id: item.id,
                companyId: user.companyId,
                receivedBaseQuantity: item.receivedBaseQuantity,
              },
              data: { receivedBaseQuantity: { increment: baseQuantity } },
            });
            if (claimed.count === 0) {
              throw new ActionError(
                "Jumlah terima berubah oleh pengguna lain. Muat ulang halaman dan coba lagi.",
                "CONFLICT",
              );
            }

            const balance = await applyStockDelta(tx, {
              companyId: user.companyId,
              productId: item.productId,
              warehouseId: purchase.warehouseId,
              delta: baseQuantity,
              actor: user,
            });

            await tx.stockMovement.create({
              data: {
                companyId: user.companyId,
                productId: item.productId,
                movementType: "PURCHASE_IN",
                quantityDelta: baseQuantity,
                previousQuantity: balance.previousQuantity,
                newQuantity: balance.newQuantity,
                reason,
                referenceType: "PURCHASE_RECEIPT",
                referenceId: created.id,
                warehouseId: purchase.warehouseId,
                createdById: user.id,
              },
            });

            // Last purchase cost per base unit policy.
            await tx.product.updateMany({
              where: { id: item.productId, companyId: user.companyId },
              data: { purchasePrice: item.baseUnitPrice },
            });
          }

          // Cost inbound: one layer/balance update per receipt item so each
          // delivery keeps its own cost provenance. The receipt's journal
          // value is the same baseQuantity x baseUnitPrice sum.
          const receiptItems = await tx.purchaseReceiptItem.findMany({
            where: { receiptId: created.id, companyId: user.companyId },
            select: {
              id: true,
              baseQuantity: true,
              purchaseItem: {
                select: { productId: true, baseUnitPrice: true },
              },
            },
          });
          let receiptValue = new Prisma.Decimal(0);
          for (const receiptItem of receiptItems) {
            await recordCostInbound(tx, {
              companyId: user.companyId,
              productId: receiptItem.purchaseItem.productId,
              quantity: receiptItem.baseQuantity,
              unitCost: receiptItem.purchaseItem.baseUnitPrice,
              sourceType: "PURCHASE_RECEIPT",
              sourceId: receiptItem.id,
            });
            receiptValue = receiptValue.add(
              receiptItem.baseQuantity.mul(
                receiptItem.purchaseItem.baseUnitPrice,
              ),
            );
          }

          // Automatic journal per actual receipt: Dr inventory (+ recoverable
          // input VAT when the company is PKP) / Cr accounts payable for the
          // gross supplier liability. Non-recoverable input VAT capitalizes
          // into the inventory debit; it is never silently dropped.
          const inputVat = roundMoney(
            new Prisma.Decimal(created.inputVatAmount ?? 0),
          );
          const taxProfile = await tx.companyTaxProfile.findUnique({
            where: { companyId: user.companyId },
            select: { pkpStatus: true },
          });
          const vatRecoverable =
            created.vatRecoverable && taxProfile?.pkpStatus === true && inputVat.gt(0);
          const payableAmount = roundMoney(receiptValue.add(inputVat));
          const inventoryDebit = vatRecoverable
            ? roundMoney(receiptValue)
            : payableAmount;
          const journalAmount = payableAmount;
          if (journalAmount.gt(0)) {
            const inventoryAccountId = await requireMappedAccountId(
              tx,
              user.companyId,
              "INVENTORY",
            );
            const payableAccountId = await requireMappedAccountId(
              tx,
              user.companyId,
              "ACCOUNTS_PAYABLE",
            );
            const lines: { accountId: string; debit?: Prisma.Decimal; credit?: Prisma.Decimal }[] = [
              { accountId: inventoryAccountId, debit: inventoryDebit },
            ];
            if (vatRecoverable) {
              lines.push({
                accountId: await requireTaxAccount(tx, user.companyId, "INPUT_VAT"),
                debit: inputVat,
              });
            }
            lines.push({ accountId: payableAccountId, credit: journalAmount });
            await postJournal(tx, {
              companyId: user.companyId,
              sourceType: "PURCHASE_RECEIPT",
              sourceId: created.id,
              description: `Penerimaan ${created.receiptNumber} (${purchase.purchaseNumber})`,
              memo: data.note || undefined,
              lines,
              createdById: user.id,
            });
          }

          // Recompute status from post-receipt quantities.
          const receivedByItem = new Map(
            validated.map(({ item, baseQuantity }) => [
              item.id,
              item.receivedBaseQuantity.add(baseQuantity),
            ]),
          );
          const allReceived = purchase.items.every((item) => {
            const received = receivedByItem.get(item.id) ?? item.receivedBaseQuantity;
            return received.gte(item.baseQuantity);
          });

          await tx.purchase.updateMany({
            where: {
              id: purchase.id,
              companyId: user.companyId,
              status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] },
            },
            data: allReceived
              ? { status: "RECEIVED", receivedAt: new Date() }
              : { status: "PARTIALLY_RECEIVED" },
          });

          await writeAuditLog(tx, user.companyId, auditActor(user), {
            action: "RECEIVE",
            entityType: "PurchaseReceipt",
            entityId: created.id,
            description: `Penerimaan ${created.receiptNumber} untuk ${purchase.purchaseNumber}.`,
            after: {
              receiptNumber: created.receiptNumber,
              purchaseId: purchase.id,
              purchaseNumber: purchase.purchaseNumber,
              note: data.note || null,
              totalValue: Number(roundMoney(receiptValue)),
              items: validated.map(({ line, item, baseQuantity }) => ({
                productId: item.productId,
                unit: item.unitSnapshot,
                enteredQuantity: Number(line.quantity),
                baseQuantity: Number(baseQuantity),
              })),
            },
            metadata: {
              purchaseId: purchase.id,
              purchaseNumber: purchase.purchaseNumber,
              allReceived,
            },
          });

          return {
            id: created.id,
            receiptNumber: created.receiptNumber,
            purchaseId: purchase.id,
          };
        });
        break;
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          const duplicate = await prisma.purchaseReceipt.findFirst({
            where: {
              companyId: user.companyId,
              clientRequestId: data.clientRequestId,
            },
            select: { receiptNumber: true, purchaseId: true },
          });
          if (duplicate) {
            return {
              ok: true,
              id: duplicate.purchaseId,
              message: `Penerimaan ${duplicate.receiptNumber} sudah tercatat sebelumnya.`,
            };
          }
          continue;
        }
        throw error;
      }
    }

    if (!receipt) {
      throw new ActionError(
        "Gagal membuat nomor penerimaan. Silakan coba lagi.",
        "CONFLICT",
      );
    }

    revalidatePurchases(receipt.purchaseId);
    return {
      ok: true,
      id: receipt.purchaseId,
      message: `Penerimaan ${receipt.receiptNumber} berhasil dicatat. Stok telah diperbarui.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}
