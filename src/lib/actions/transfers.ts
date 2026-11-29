"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth-guards";
import { ActionError, type ActionResult } from "@/lib/errors";
import { todayKey } from "@/lib/periods";
import { resolveUnit, toBaseQuantity, type UnitLike } from "@/lib/units";
import { auditActor, writeAuditLog } from "@/lib/audit";
import {
  assertWarehousesNotCounting,
  lockWarehouseKeys,
} from "@/lib/stock";
import { assertWarehouseBranchAccess } from "@/lib/branch-access";
import type { CurrentUser } from "@/lib/auth-guards";

const transferItemSchema = z.object({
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
});

const createSchema = z.object({
  fromWarehouseId: z.string().uuid("Gudang asal tidak valid."),
  toWarehouseId: z.string().uuid("Gudang tujuan tidak valid."),
  note: z.preprocess(
    (value) =>
      value === null ||
      (typeof value === "string" && value.trim() === "")
        ? undefined
        : value,
    z.string().trim().max(300, "Catatan maksimal 300 karakter.").optional(),
  ),
  items: z
    .array(transferItemSchema)
    .min(1, "Minimal satu produk diperlukan.")
    .max(100, "Terlalu banyak produk dalam satu transfer."),
});

const idSchema = z.object({
  transferId: z.string().uuid("Transfer tidak valid."),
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
  console.error("[transfers action]", error);
  return {
    ok: false,
    error: "Terjadi kesalahan pada server. Silakan coba lagi.",
    code: "BUSINESS",
  };
}

function revalidateTransfers(transferId?: string) {
  revalidatePath("/inventory/transfers");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  if (transferId) revalidatePath(`/inventory/transfers/${transferId}`);
}

async function nextTransferNumber(
  tx: Prisma.TransactionClient,
  companyId: string,
): Promise<string> {
  const prefix = `TRF-${todayKey().replaceAll("-", "")}`;
  const last = await tx.stockTransfer.findFirst({
    where: { companyId, transferNumber: { startsWith: prefix } },
    orderBy: { transferNumber: "desc" },
    select: { transferNumber: true },
  });

  let sequence = 1;
  if (last) {
    const parsed = Number.parseInt(
      last.transferNumber.slice(last.transferNumber.lastIndexOf("-") + 1),
      10,
    );
    if (Number.isFinite(parsed) && parsed >= 0) sequence = parsed + 1;
  }

  return `${prefix}-${String(sequence).padStart(4, "0")}`;
}

async function assertTransferableWarehouses(
  tx: Prisma.TransactionClient,
  user: CurrentUser,
  fromWarehouseId: string,
  toWarehouseId: string,
) {
  const companyId = user.companyId;
  if (fromWarehouseId === toWarehouseId) {
    throw new ActionError(
      "Gudang asal dan tujuan tidak boleh sama.",
      "VALIDATION",
    );
  }

  const warehouses = await tx.warehouse.findMany({
    where: {
      companyId,
      id: { in: [fromWarehouseId, toWarehouseId] },
    },
    select: { id: true, isActive: true },
  });

  if (warehouses.length !== 2) {
    throw new ActionError(
      "Salah satu gudang tidak ditemukan di perusahaan ini.",
      "NOT_FOUND",
    );
  }
  if (warehouses.some((warehouse) => !warehouse.isActive)) {
    throw new ActionError(
      "Transfer hanya dapat dilakukan antar gudang yang aktif.",
      "BUSINESS",
    );
  }

  // Both the source and destination branches must be writable by the actor.
  await assertWarehouseBranchAccess(tx, user, fromWarehouseId, {
    forWrite: true,
  });
  await assertWarehouseBranchAccess(tx, user, toWarehouseId, {
    forWrite: true,
  });
}

export async function createTransferAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("transfers.manage");

    let rawItems: unknown;
    try {
      rawItems = JSON.parse(String(formData.get("items") ?? "[]"));
    } catch {
      return { ok: false, error: "Data produk transfer tidak valid." };
    }

    const parsed = createSchema.safeParse({
      fromWarehouseId: formData.get("fromWarehouseId"),
      toWarehouseId: formData.get("toWarehouseId"),
      note: formData.get("note"),
      items: rawItems,
    });
    if (!parsed.success) return validationError(parsed.error);

    const data = parsed.data;

    // Merge duplicate product+unit lines, then resolve units to base
    // quantities. All stored quantities remain in base units.
    const merged = new Map<string, { productId: string; unitId?: string; quantity: Prisma.Decimal }>();
    for (const item of data.items) {
      const qty = new Prisma.Decimal(item.quantity);
      const key = `${item.productId}|${item.unitId ?? ""}`;
      const existing = merged.get(key);
      if (existing) {
        existing.quantity = existing.quantity.add(qty);
      } else {
        merged.set(key, { productId: item.productId, unitId: item.unitId, quantity: qty });
      }
    }
    const rawLines = [...merged.values()];

    let transfer: { id: string; transferNumber: string } | null = null;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        transfer = await prisma.$transaction(async (tx) => {
          await assertTransferableWarehouses(
            tx,
            user,
            data.fromWarehouseId,
            data.toWarehouseId,
          );

          const products = await tx.product.findMany({
            where: {
              companyId: user.companyId,
              isActive: true,
              id: { in: rawLines.map((line) => line.productId) },
            },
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
          if (products.length !== new Set(rawLines.map((l) => l.productId)).size) {
            throw new ActionError(
              "Salah satu produk tidak ditemukan atau sudah nonaktif.",
              "NOT_FOUND",
            );
          }
          const productMap = new Map(products.map((p) => [p.id, p]));

          const lines = rawLines.map((line) => {
            const product = productMap.get(line.productId);
            const unit = product
              ? resolveUnit(product.unit, product.productUnits as UnitLike[], line.unitId)
              : null;
            const baseQuantity = unit ? toBaseQuantity(line.quantity, unit.factor) : null;
            if (!unit || baseQuantity === null) {
              throw new ActionError(
                baseQuantity === null && unit
                  ? "Jumlah tidak dapat dikonversi tepat ke satuan dasar."
                  : "Satuan tidak ditemukan atau sudah nonaktif.",
                "VALIDATION",
              );
            }
            return { ...line, unit, baseQuantity };
          });

          const transferNumber = await nextTransferNumber(tx, user.companyId);

          const created = await tx.stockTransfer.create({
            data: {
              companyId: user.companyId,
              transferNumber,
              fromWarehouseId: data.fromWarehouseId,
              toWarehouseId: data.toWarehouseId,
              status: "DRAFT",
              note: data.note || null,
              createdById: user.id,
              items: {
                create: lines.map((line) => ({
                  companyId: user.companyId,
                  productId: line.productId,
                  quantity: line.baseQuantity,
                  unitSnapshot: line.unit.label,
                  enteredQuantity: line.quantity,
                })),
              },
            },
            select: { id: true, transferNumber: true },
          });

          await writeAuditLog(tx, user.companyId, auditActor(user), {
            action: "CREATE",
            entityType: "StockTransfer",
            entityId: created.id,
            description: `Draft transfer ${created.transferNumber} dibuat.`,
            after: {
              transferNumber: created.transferNumber,
              fromWarehouseId: data.fromWarehouseId,
              toWarehouseId: data.toWarehouseId,
              status: "DRAFT",
              note: data.note || null,
              items: lines.map((line) => ({
                productId: line.productId,
                unit: line.unit.label,
                enteredQuantity: Number(line.quantity),
                baseQuantity: Number(line.baseQuantity),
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

    if (!transfer) {
      throw new ActionError(
        "Gagal membuat nomor transfer. Silakan coba lagi.",
        "CONFLICT",
      );
    }

    revalidateTransfers(transfer.id);
    return {
      ok: true,
      id: transfer.id,
      message: `Draft transfer ${transfer.transferNumber} dibuat.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function completeTransferAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("transfers.manage");
    const parsed = idSchema.safeParse({ transferId: formData.get("transferId") });
    if (!parsed.success) return validationError(parsed.error);

    const { transferId } = parsed.data;

    await prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id: transferId, companyId: user.companyId },
        select: {
          id: true,
          status: true,
          transferNumber: true,
          fromWarehouseId: true,
          toWarehouseId: true,
          items: {
            select: { productId: true, quantity: true },
            orderBy: { productId: "asc" },
          },
        },
      });

      if (!transfer) {
        throw new ActionError("Transfer tidak ditemukan.", "NOT_FOUND");
      }
      if (transfer.status !== "DRAFT") {
        throw new ActionError(
          transfer.status === "COMPLETED"
            ? "Transfer ini sudah diselesaikan."
            : "Transfer yang dibatalkan tidak dapat diselesaikan.",
          "CONFLICT",
        );
      }

      await assertTransferableWarehouses(
        tx,
        user,
        transfer.fromWarehouseId,
        transfer.toWarehouseId,
      );

      // Both warehouses must be free of active stock-opname counts. Sorted
      // inside lockWarehouseKeys keeps lock ordering deadlock-free.
      await lockWarehouseKeys(tx, user.companyId, [
        transfer.fromWarehouseId,
        transfer.toWarehouseId,
      ]);
      await assertWarehousesNotCounting(tx, user.companyId, [
        transfer.fromWarehouseId,
        transfer.toWarehouseId,
      ]);

      // Claim the transfer atomically: only a DRAFT row can transition, so
      // concurrent completion attempts lose the race here.
      const claimed = await tx.stockTransfer.updateMany({
        where: { id: transfer.id, companyId: user.companyId, status: "DRAFT" },
        data: { status: "COMPLETED", completedAt: new Date() },
      });
      if (claimed.count === 0) {
        throw new ActionError(
          "Transfer sudah diproses oleh pengguna lain.",
          "CONFLICT",
        );
      }

      // Deterministic ordering keeps concurrent transfers deadlock-free.
      const items = [...transfer.items].sort((a, b) =>
        a.productId.localeCompare(b.productId),
      );

      for (const item of items) {
        const qty = item.quantity;

        const sourceStock = await tx.productStock.findUnique({
          where: {
            companyId_productId_warehouseId: {
              companyId: user.companyId,
              productId: item.productId,
              warehouseId: transfer.fromWarehouseId,
            },
          },
          select: { quantity: true },
        });
        const sourcePrevious = sourceStock?.quantity ?? new Prisma.Decimal(0);
        const sourceNext = sourcePrevious.sub(qty);
        if (sourceNext.lt(0)) {
          throw new ActionError(
            "Stok di gudang asal tidak mencukupi untuk transfer ini.",
            "BUSINESS",
          );
        }

        const sourceUpdated = await tx.productStock.updateMany({
          where: {
            companyId: user.companyId,
            productId: item.productId,
            warehouseId: transfer.fromWarehouseId,
            quantity: { gte: qty },
          },
          data: { quantity: { decrement: qty } },
        });
        if (sourceUpdated.count === 0) {
          // No balance row existed yet but the check above passed only when
          // previous >= qty; with no row previous is 0, so this is unreachable
          // for positive qty — guard anyway.
          if (sourceStock) {
            throw new ActionError(
              "Stok gudang asal berubah. Muat ulang dan coba lagi.",
              "CONFLICT",
            );
          }
          await tx.productStock.create({
            data: {
              companyId: user.companyId,
              productId: item.productId,
              warehouseId: transfer.fromWarehouseId,
              quantity: sourceNext,
            },
          });
        }

        const destStock = await tx.productStock.findUnique({
          where: {
            companyId_productId_warehouseId: {
              companyId: user.companyId,
              productId: item.productId,
              warehouseId: transfer.toWarehouseId,
            },
          },
          select: { quantity: true },
        });
        const destPrevious = destStock?.quantity ?? new Prisma.Decimal(0);
        const destNext = destPrevious.add(qty);

        const destUpdated = await tx.productStock.updateMany({
          where: {
            companyId: user.companyId,
            productId: item.productId,
            warehouseId: transfer.toWarehouseId,
          },
          data: { quantity: { increment: qty } },
        });
        if (destUpdated.count === 0) {
          await tx.productStock.create({
            data: {
              companyId: user.companyId,
              productId: item.productId,
              warehouseId: transfer.toWarehouseId,
              quantity: destNext,
            },
          });
        }

        const reason = `Transfer ${transfer.id}`;
        await tx.stockMovement.create({
          data: {
            companyId: user.companyId,
            productId: item.productId,
            movementType: "TRANSFER_OUT",
            quantityDelta: qty.neg(),
            previousQuantity: sourcePrevious,
            newQuantity: sourceNext,
            reason,
            referenceType: "TRANSFER",
            referenceId: transfer.id,
            warehouseId: transfer.fromWarehouseId,
            transferId: transfer.id,
            createdById: user.id,
          },
        });
        await tx.stockMovement.create({
          data: {
            companyId: user.companyId,
            productId: item.productId,
            movementType: "TRANSFER_IN",
            quantityDelta: qty,
            previousQuantity: destPrevious,
            newQuantity: destNext,
            reason,
            referenceType: "TRANSFER",
            referenceId: transfer.id,
            warehouseId: transfer.toWarehouseId,
            transferId: transfer.id,
            createdById: user.id,
          },
        });
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "COMPLETE",
        entityType: "StockTransfer",
        entityId: transfer.id,
        description: `Transfer ${transfer.transferNumber} diselesaikan.`,
        before: { status: "DRAFT" },
        after: {
          status: "COMPLETED",
          items: items.map((item) => ({
            productId: item.productId,
            quantity: Number(item.quantity),
          })),
        },
        metadata: {
          transferNumber: transfer.transferNumber,
          fromWarehouseId: transfer.fromWarehouseId,
          toWarehouseId: transfer.toWarehouseId,
        },
      });
    });

    revalidateTransfers(transferId);
    return { ok: true, message: "Transfer selesai. Stok telah dipindahkan." };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function cancelTransferAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("transfers.manage");
    const parsed = idSchema.safeParse({ transferId: formData.get("transferId") });
    if (!parsed.success) return validationError(parsed.error);

    const { transferId } = parsed.data;

    await prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id: transferId, companyId: user.companyId },
        select: { id: true, status: true, transferNumber: true },
      });

      const result = await tx.stockTransfer.updateMany({
        where: {
          id: transferId,
          companyId: user.companyId,
          status: "DRAFT",
        },
        data: { status: "CANCELLED", cancelledAt: new Date() },
      });

      if (result.count === 0) {
        if (!transfer) {
          throw new ActionError("Transfer tidak ditemukan.", "NOT_FOUND");
        }
        throw new ActionError(
          transfer.status === "COMPLETED"
            ? "Transfer yang sudah selesai tidak dapat dibatalkan. Buat transfer balik untuk koreksi."
            : "Transfer ini sudah dibatalkan.",
          "CONFLICT",
        );
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CANCEL",
        entityType: "StockTransfer",
        entityId: transferId,
        description: `Draft transfer ${transfer?.transferNumber ?? transferId} dibatalkan.`,
        before: { status: "DRAFT" },
        after: { status: "CANCELLED" },
        metadata: { transferNumber: transfer?.transferNumber ?? null },
      });
    });

    revalidateTransfers(transferId);
    return { ok: true, message: "Draft transfer dibatalkan." };
  } catch (error) {
    return handleActionError(error);
  }
}
