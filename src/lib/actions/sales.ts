"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth-guards";
import { ActionError, type ActionResult } from "@/lib/errors";
import { formatQuantity } from "@/lib/format";
import { todayKey } from "@/lib/periods";
import { applyStockDelta } from "@/lib/stock";
import { consumeCostOutbound, restoreSaleCost } from "@/lib/costing";
import {
  effectiveSellingPrice,
  resolveUnit,
  toBaseQuantity,
  type UnitLike,
} from "@/lib/units";

export type CheckoutResult =
  | {
      ok: true;
      saleId: string;
      transactionNumber: string;
      totalAmount: number;
      paymentMethod: string;
      itemCount: number;
      alreadyRecorded?: boolean;
    }
  | { ok: false; error: string };

const checkoutSchema = z.object({
  paymentMethod: z.enum([
    "CASH",
    "BANK_TRANSFER",
    "QRIS",
    "CARD",
    "E_WALLET",
  ]),
  clientRequestId: z.string().uuid("Permintaan transaksi tidak valid."),
  items: z
    .array(
      z.object({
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
      }),
    )
    .min(1, "Keranjang masih kosong.")
    .max(100, "Terlalu banyak item dalam satu transaksi."),
  warehouseId: z.preprocess(
    (value) =>
      value === null ||
      (typeof value === "string" && (value.trim() === "" || value === "none"))
        ? undefined
        : value,
    z.string().uuid("Gudang tidak valid.").optional(),
  ),
});

async function nextTransactionNumber(companyId: string): Promise<string> {
  const prefix = `TRX-${todayKey().replaceAll("-", "")}`;
  const last = await prisma.sale.findFirst({
    where: { companyId, transactionNumber: { startsWith: prefix } },
    orderBy: { transactionNumber: "desc" },
    select: { transactionNumber: true },
  });

  let sequence = 1;
  if (last) {
    const parsed = Number.parseInt(last.transactionNumber.slice(prefix.length + 1), 10);
    if (Number.isFinite(parsed) && parsed >= 0) sequence = parsed + 1;
  }

  return `${prefix}-${String(sequence).padStart(4, "0")}`;
}

export async function checkoutAction(formData: FormData): Promise<CheckoutResult> {
  try {
    const user = await requireActionUser("pos.use");

    let rawItems: unknown;
    try {
      rawItems = JSON.parse(String(formData.get("items") ?? "[]"));
    } catch {
      return { ok: false, error: "Data keranjang tidak valid." };
    }

    const parsed = checkoutSchema.safeParse({
      paymentMethod: formData.get("paymentMethod"),
      clientRequestId: formData.get("clientRequestId"),
      warehouseId: formData.get("warehouseId"),
      items: rawItems,
    });

    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Data transaksi tidak valid.",
      };
    }

    const { paymentMethod, clientRequestId, warehouseId } = parsed.data;

    const existing = await prisma.sale.findFirst({
      where: { companyId: user.companyId, clientRequestId },
      select: {
        id: true,
        transactionNumber: true,
        totalAmount: true,
        paymentMethod: true,
        _count: { select: { items: true } },
      },
    });

    if (existing) {
      return {
        ok: true,
        saleId: existing.id,
        transactionNumber: existing.transactionNumber,
        totalAmount: Number(existing.totalAmount),
        paymentMethod: existing.paymentMethod,
        itemCount: existing._count.items,
        alreadyRecorded: true,
      };
    }

    // Merge identical product+unit lines.
    const merged = new Map<string, { productId: string; unitId?: string; quantity: number }>();
    for (const item of parsed.data.items) {
      const key = `${item.productId}|${item.unitId ?? ""}`;
      const existing = merged.get(key);
      if (existing) {
        existing.quantity += item.quantity;
      } else {
        merged.set(key, {
          productId: item.productId,
          unitId: item.unitId,
          quantity: item.quantity,
        });
      }
    }

    const lines = [...merged.values()].map((line) => ({
      productId: line.productId,
      unitId: line.unitId,
      quantity: new Prisma.Decimal(line.quantity),
    }));

    const products = await prisma.product.findMany({
      where: {
        companyId: user.companyId,
        isActive: true,
        id: { in: [...new Set(lines.map((line) => line.productId))] },
      },
      select: {
        id: true,
        name: true,
        sku: true,
        unit: true,
        sellingPrice: true,
        purchasePrice: true,
        stockQuantity: true,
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

    const productMap = new Map(products.map((product) => [product.id, product]));

    // Resolve units and convert to base quantities up-front so stock checks
    // and error messages operate on authoritative base units.
    const resolvedLines = lines.map((line) => {
      const product = productMap.get(line.productId);
      if (!product) return { line, product: null, unit: null, baseQuantity: null, unitPrice: null };
      const unit = resolveUnit(
        product.unit,
        product.productUnits as UnitLike[],
        line.unitId,
      );
      const baseQuantity = unit
        ? toBaseQuantity(line.quantity, unit.factor)
        : null;
      const unitPrice =
        unit && baseQuantity !== null
          ? effectiveSellingPrice(
              product.sellingPrice,
              unit.factor,
              unit.sellingPriceOverride,
            )
          : null;
      return { line, product, unit, baseQuantity, unitPrice };
    });

    for (const entry of resolvedLines) {
      const { line, product, unit, baseQuantity, unitPrice } = entry;
      if (!product || !unit || baseQuantity === null || unitPrice === null) {
        return {
          ok: false,
          error: unit && baseQuantity === null
            ? `Jumlah ${product?.name ?? "produk"} tidak dapat dikonversi tepat ke satuan dasar.`
            : "Salah satu produk tidak tersedia, satuan tidak valid, atau sudah dinonaktifkan.",
        };
      }
      if (product.stockQuantity.lt(baseQuantity)) {
        return {
          ok: false,
          error: `Stok ${product.name} tidak mencukupi. Tersedia ${formatQuantity(product.stockQuantity, product.unit)}.`,
        };
      }
      void line;
    }

    const warehouse = await prisma.warehouse.findFirst({
      where: warehouseId
        ? { id: warehouseId, companyId: user.companyId, isActive: true }
        : { companyId: user.companyId, isDefault: true, isActive: true },
      select: { id: true, name: true },
    });
    if (!warehouse) {
      return {
        ok: false,
        error: warehouseId
          ? "Gudang yang dipilih tidak ditemukan atau sudah nonaktif."
          : "Belum ada gudang default aktif untuk memproses penjualan.",
      };
    }

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const transactionNumber = await nextTransactionNumber(user.companyId);

      try {
        const result = await prisma.$transaction(async (tx) => {
          const snapshots = [];

          for (const entry of resolvedLines) {
            const { product, unit, baseQuantity, unitPrice } = entry;
            if (!product || !unit || baseQuantity === null || unitPrice === null) {
              throw new ActionError("Produk tidak ditemukan.", "NOT_FOUND");
            }
            const enteredQuantity = entry.line.quantity;

            const balance = await applyStockDelta(tx, {
              companyId: user.companyId,
              productId: product.id,
              warehouseId: warehouse.id,
              delta: baseQuantity.neg(),
            });

            snapshots.push({
              product,
              unit,
              quantity: enteredQuantity,
              baseQuantity,
              unitPrice,
              previousQuantity: balance.previousQuantity,
              newQuantity: balance.newQuantity,
              subtotal: unitPrice.mul(enteredQuantity),
            });
          }

          const totalAmount = snapshots.reduce(
            (sum, snapshot) => sum.add(snapshot.subtotal),
            new Prisma.Decimal(0),
          );

          const sale = await tx.sale.create({
            data: {
              companyId: user.companyId,
              transactionNumber,
              cashierId: user.id,
              paymentMethod,
              status: "COMPLETED",
              totalAmount,
              clientRequestId,
              warehouseId: warehouse.id,
              items: {
                create: snapshots.map((snapshot) => ({
                  productId: snapshot.product.id,
                  productNameSnapshot: snapshot.product.name,
                  skuSnapshot: snapshot.product.sku,
                  unitSnapshot: snapshot.unit.label,
                  quantity: snapshot.quantity,
                  baseQuantity: snapshot.baseQuantity,
                  conversionFactorSnapshot: snapshot.unit.factor,
                  sellingPriceSnapshot: snapshot.unitPrice,
                  purchaseCostSnapshot: snapshot.product.purchasePrice,
                  subtotal: snapshot.subtotal,
                })),
              },
            },
            select: {
              id: true,
              transactionNumber: true,
              items: { select: { id: true, productId: true, unitSnapshot: true } },
            },
          });

          const saleItemByLine = new Map(
            sale.items.map((item) => [
              `${item.productId}|${item.unitSnapshot}`,
              item.id,
            ]),
          );
          for (const snapshot of snapshots) {
            const saleItemId = saleItemByLine.get(
              `${snapshot.product.id}|${snapshot.unit.label}`,
            );
            const costAmount = await consumeCostOutbound(tx, {
              companyId: user.companyId,
              productId: snapshot.product.id,
              quantity: snapshot.baseQuantity,
              referenceType: "SALE",
              referenceId: sale.id,
              saleId: sale.id,
              saleItemId,
            });
            if (costAmount !== null && saleItemId) {
              await tx.saleItem.update({
                where: { id: saleItemId },
                data: { costAmount },
              });
            }
          }

          for (const snapshot of snapshots) {
            await tx.stockMovement.create({
              data: {
                companyId: user.companyId,
                productId: snapshot.product.id,
                movementType: "SALE",
                quantityDelta: snapshot.baseQuantity.neg(),
                previousQuantity: snapshot.previousQuantity,
                newQuantity: snapshot.newQuantity,
                reason: `Penjualan ${sale.transactionNumber}`,
                referenceType: "SALE",
                referenceId: sale.id,
                warehouseId: warehouse.id,
                createdById: user.id,
              },
            });
          }

          return {
            saleId: sale.id,
            transactionNumber: sale.transactionNumber,
            totalAmount,
            itemCount: snapshots.length,
          };
        });

        revalidatePath("/pos");
        revalidatePath("/sales");
        revalidatePath("/dashboard");
        revalidatePath("/inventory");

        return {
          ok: true,
          saleId: result.saleId,
          transactionNumber: result.transactionNumber,
          totalAmount: Number(result.totalAmount),
          paymentMethod,
          itemCount: result.itemCount,
        };
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          const duplicate = await prisma.sale.findFirst({
            where: { companyId: user.companyId, clientRequestId },
            select: {
              id: true,
              transactionNumber: true,
              totalAmount: true,
              paymentMethod: true,
              _count: { select: { items: true } },
            },
          });
          if (duplicate) {
            return {
              ok: true,
              saleId: duplicate.id,
              transactionNumber: duplicate.transactionNumber,
              totalAmount: Number(duplicate.totalAmount),
              paymentMethod: duplicate.paymentMethod,
              itemCount: duplicate._count.items,
              alreadyRecorded: true,
            };
          }
          continue;
        }
        throw error;
      }
    }

    throw new ActionError(
      "Gagal membuat nomor transaksi. Silakan coba lagi.",
      "CONFLICT",
    );
  } catch (error) {
    if (error instanceof ActionError) {
      return { ok: false, error: error.message };
    }
    console.error("[checkout action]", error);
    return {
      ok: false,
      error: "Transaksi gagal diproses. Silakan coba lagi.",
    };
  }
}

const voidSchema = z.object({
  saleId: z.string().uuid("Transaksi tidak valid."),
  reason: z
    .string()
    .trim()
    .min(5, "Alasan pembatalan minimal 5 karakter.")
    .max(300, "Alasan maksimal 300 karakter."),
});

export async function voidSaleAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("sales.void");
    const parsed = voidSchema.safeParse({
      saleId: formData.get("saleId"),
      reason: formData.get("reason"),
    });

    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Data tidak valid.",
        code: "VALIDATION",
      };
    }

    const sale = await prisma.sale.findFirst({
      where: { id: parsed.data.saleId, companyId: user.companyId },
      select: {
        id: true,
        transactionNumber: true,
        status: true,
        warehouseId: true,
        items: {
          select: {
            id: true,
            productId: true,
            baseQuantity: true,
            purchaseCostSnapshot: true,
            costAmount: true,
          },
        },
      },
    });

    if (!sale) {
      throw new ActionError("Transaksi tidak ditemukan.", "NOT_FOUND");
    }

    if (sale.status === "VOIDED") {
      throw new ActionError("Transaksi ini sudah dibatalkan.", "CONFLICT");
    }

    // Restore stock to the warehouse the sale drew from; fall back to the
    // company default for legacy rows without a warehouse reference.
    let warehouseId = sale.warehouseId;
    if (!warehouseId) {
      const fallback = await prisma.warehouse.findFirst({
        where: {
          companyId: user.companyId,
          isDefault: true,
          isActive: true,
        },
        select: { id: true },
      });
      if (!fallback) {
        throw new ActionError(
          "Gudang asal transaksi tidak ditemukan dan tidak ada gudang default aktif.",
          "CONFLICT",
        );
      }
      warehouseId = fallback.id;
    }

    await prisma.$transaction(async (tx) => {
      const updated = await tx.sale.updateMany({
        where: {
          id: sale.id,
          companyId: user.companyId,
          status: "COMPLETED",
        },
        data: {
          status: "VOIDED",
          voidedAt: new Date(),
          voidedById: user.id,
          voidReason: parsed.data.reason,
        },
      });

      if (updated.count === 0) {
        throw new ActionError(
          "Transaksi sudah dibatalkan oleh pengguna lain.",
          "CONFLICT",
        );
      }

      for (const item of sale.items) {
        const balance = await applyStockDelta(tx, {
          companyId: user.companyId,
          productId: item.productId,
          warehouseId,
          delta: item.baseQuantity,
        });

        await tx.stockMovement.create({
          data: {
            companyId: user.companyId,
            productId: item.productId,
            movementType: "SALE_VOID",
            quantityDelta: item.baseQuantity,
            previousQuantity: balance.previousQuantity,
            newQuantity: balance.newQuantity,
            reason: `Pembatalan ${sale.transactionNumber}: ${parsed.data.reason}`,
            referenceType: "SALE_VOID",
            referenceId: sale.id,
            warehouseId,
            createdById: user.id,
          },
        });
      }

      await restoreSaleCost(tx, {
        companyId: user.companyId,
        saleId: sale.id,
        items: sale.items,
      });
    });

    revalidatePath("/sales");
    revalidatePath(`/sales/${sale.id}`);
    revalidatePath("/dashboard");
    revalidatePath("/inventory");
    revalidatePath("/reports/financial");

    return {
      ok: true,
      id: sale.id,
      message: `Transaksi ${sale.transactionNumber} dibatalkan dan stok dikembalikan.`,
    };
  } catch (error) {
    if (error instanceof ActionError) {
      return { ok: false, error: error.message, code: error.code };
    }
    console.error("[void sale action]", error);
    return {
      ok: false,
      error: "Gagal membatalkan transaksi. Silakan coba lagi.",
    };
  }
}
