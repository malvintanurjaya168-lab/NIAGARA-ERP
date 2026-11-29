"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth-guards";
import { auditActor, writeAuditLog } from "@/lib/audit";
import { ActionError, type ActionResult } from "@/lib/errors";

const initSchema = z.object({
  method: z.enum(["WEIGHTED_AVERAGE", "FIFO"]),
});

function handleActionError(error: unknown): ActionResult {
  if (error instanceof ActionError) {
    return { ok: false, error: error.message, code: error.code };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return {
        ok: false,
        error: "Data biaya sudah ada untuk perusahaan ini.",
        code: "CONFLICT",
      };
    }
  }
  console.error("[costing action]", error);
  return {
    ok: false,
    error: "Terjadi kesalahan pada server. Silakan coba lagi.",
    code: "BUSINESS",
  };
}

/**
 * OWNER-only one-time costing activation. Seeds opening cost records for all
 * existing products inside a single transaction and locks the method.
 * Never runs automatically — requires explicit confirmation from the UI.
 */
export async function initializeCostingAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("settings.manage");
    if (user.role !== "OWNER") {
      throw new ActionError(
        "Hanya OWNER yang dapat mengaktifkan metode costing.",
        "FORBIDDEN",
      );
    }

    const parsed = initSchema.safeParse({
      method: formData.get("method"),
    });
    if (!parsed.success) {
      return {
        ok: false,
        error: "Metode costing tidak valid.",
        code: "VALIDATION",
      };
    }
    const method = parsed.data.method;

    const result = await prisma.$transaction(async (tx) => {
      // Atomic claim: only succeeds while the company is still on LAST_COST
      // and has never been activated. This is the method lock.
      const claimed = await tx.company.updateMany({
        where: {
          id: user.companyId,
          costingMethod: "LAST_COST",
          costingActivatedAt: null,
        },
        data: {
          costingMethod: method,
          costingActivatedAt: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw new ActionError(
          "Metode costing sudah diaktifkan dan tidak dapat diubah pada versi ini.",
          "CONFLICT",
        );
      }

      // Verify the physical stock invariant before seeding cost records.
      const stockCheck = await tx.product.findMany({
        where: { companyId: user.companyId },
        select: {
          id: true,
          stockQuantity: true,
          productStocks: { select: { quantity: true } },
        },
      });
      const hasMismatch = stockCheck.some((product) => {
        const sum = product.productStocks.reduce(
          (total, row) => total.add(row.quantity),
          new Prisma.Decimal(0),
        );
        return !sum.equals(product.stockQuantity);
      });
      if (hasMismatch) {
        throw new ActionError(
          "Invarian stok tidak terpenuhi (TOTAL stok ≠ jumlah ProductStock). Perbaiki data stok terlebih dahulu.",
          "BUSINESS",
        );
      }

      const [existingLayers, existingBalances] = await Promise.all([
        tx.inventoryCostLayer.count({ where: { companyId: user.companyId } }),
        tx.productCostBalance.count({ where: { companyId: user.companyId } }),
      ]);
      if (existingLayers > 0 || existingBalances > 0) {
        throw new ActionError(
          "Data biaya sudah ada untuk perusahaan ini. Inisialisasi dibatalkan.",
          "CONFLICT",
        );
      }

      const products = await tx.product.findMany({
        where: { companyId: user.companyId },
        select: { id: true, stockQuantity: true, purchasePrice: true },
        orderBy: { id: "asc" },
      });

      let seeded = 0;
      for (const product of products) {
        if (method === "FIFO") {
          if (product.stockQuantity.lte(0)) continue;
          await tx.inventoryCostLayer.create({
            data: {
              companyId: user.companyId,
              productId: product.id,
              sourceType: "OPENING",
              sourceId: product.id,
              quantityIn: product.stockQuantity,
              quantityRemaining: product.stockQuantity,
              unitCost: product.purchasePrice,
              receivedAt: new Date(0), // opening layers sort before all receipts
            },
          });
          seeded += 1;
        } else {
          const totalValue = product.stockQuantity.mul(product.purchasePrice);
          await tx.productCostBalance.create({
            data: {
              companyId: user.companyId,
              productId: product.id,
              averageUnitCost: product.purchasePrice,
              totalQuantity: product.stockQuantity,
              totalValue,
            },
          });
          seeded += 1;
        }
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "CostingConfig",
        entityId: user.companyId,
        description: `Metode costing diaktifkan: ${method}.`,
        before: { costingMethod: "LAST_COST", costingActivatedAt: null },
        after: { costingMethod: method, costingActivatedAt: new Date().toISOString(), seeded },
      });

      return { method, seeded };
    });

    revalidatePath("/settings");
    revalidatePath("/inventory");
    revalidatePath("/reports/financial");
    return {
      ok: true,
      message:
        result.method === "FIFO"
          ? `Costing FIFO diaktifkan. ${result.seeded} layer stok awal dibuat.`
          : `Costing Rata-rata tertimbang diaktifkan. ${result.seeded} saldo biaya dibuat.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}
