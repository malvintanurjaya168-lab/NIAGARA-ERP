"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth-guards";
import { ActionError, type ActionResult } from "@/lib/errors";
import { todayKey } from "@/lib/periods";
import { applyStockDelta, lockWarehouseKeys } from "@/lib/stock";
import { assertWarehouseBranchAccess } from "@/lib/branch-access";
import { auditActor, writeAuditLog } from "@/lib/audit";

const uuid = z.string().uuid("ID tidak valid.");

const createSchema = z.object({
  warehouseId: uuid,
  note: z.preprocess(
    (value) =>
      value === null ||
      (typeof value === "string" && value.trim() === "")
        ? undefined
        : value,
    z.string().trim().max(500, "Catatan maksimal 500 karakter.").optional(),
  ),
});

function revalidateOpname(sessionId?: string) {
  revalidatePath("/inventory/stock-opname");
  revalidatePath("/inventory");
  if (sessionId) revalidatePath(`/inventory/stock-opname/${sessionId}`);
}

async function nextOpnameNumber(
  tx: Prisma.TransactionClient,
  companyId: string,
): Promise<string> {
  const prefix = `OPN-${todayKey().replaceAll("-", "")}`;
  const last = await tx.stockOpnameSession.findFirst({
    where: { companyId, opnameNumber: { startsWith: prefix } },
    orderBy: { opnameNumber: "desc" },
    select: { opnameNumber: true },
  });

  let sequence = 1;
  if (last) {
    const parsed = Number.parseInt(
      last.opnameNumber.slice(last.opnameNumber.lastIndexOf("-") + 1),
      10,
    );
    if (Number.isFinite(parsed) && parsed >= 0) sequence = parsed + 1;
  }

  return `${prefix}-${String(sequence).padStart(4, "0")}`;
}

async function getSessionOrThrow(
  tx: Prisma.TransactionClient,
  companyId: string,
  sessionId: string,
) {
  const session = await tx.stockOpnameSession.findFirst({
    where: { id: sessionId, companyId },
    select: {
      id: true,
      opnameNumber: true,
      warehouseId: true,
      status: true,
      note: true,
    },
  });
  if (!session) {
    throw new ActionError("Sesi stock opname tidak ditemukan.", "NOT_FOUND");
  }
  return session;
}

/** DRAFT: create an opname session for a warehouse. No stock changes. */
export async function createOpnameSessionAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("inventory.opname");
    const parsed = createSchema.safeParse({
      warehouseId: formData.get("warehouseId"),
      note: formData.get("note"),
    });
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Data tidak valid.",
        code: "VALIDATION",
      };
    }

    const session = await prisma.$transaction(async (tx) => {
      const warehouse = await tx.warehouse.findFirst({
        where: {
          id: parsed.data.warehouseId,
          companyId: user.companyId,
          isActive: true,
        },
        select: { id: true, name: true },
      });
      if (!warehouse) {
        throw new ActionError(
          "Gudang tidak ditemukan atau sudah nonaktif.",
          "NOT_FOUND",
        );
      }
      await assertWarehouseBranchAccess(tx, user, warehouse.id, {
        forWrite: true,
      });

      const opnameNumber = await nextOpnameNumber(tx, user.companyId);
      const created = await tx.stockOpnameSession.create({
        data: {
          companyId: user.companyId,
          opnameNumber,
          warehouseId: warehouse.id,
          note: parsed.data.note || null,
          createdById: user.id,
        },
        select: { id: true, opnameNumber: true },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CREATE",
        entityType: "StockOpnameSession",
        entityId: created.id,
        description: `Sesi stock opname ${created.opnameNumber} dibuat untuk ${warehouse.name}.`,
        after: {
          opnameNumber: created.opnameNumber,
          warehouseId: warehouse.id,
          status: "DRAFT",
          note: parsed.data.note || null,
        },
      });

      return created;
    });

    revalidateOpname(session.id);
    return {
      ok: true,
      id: session.id,
      message: `Sesi ${session.opnameNumber} dibuat.`,
    };
  } catch (error) {
    if (error instanceof ActionError) {
      return { ok: false, error: error.message, code: error.code };
    }
    console.error("[create opname]", error);
    return { ok: false, error: "Gagal membuat sesi stock opname." };
  }
}

/**
 * DRAFT → COUNTING: snapshot expected quantities for every product that is
 * active or still holds stock in the warehouse, then lock the warehouse
 * against all other stock mutations.
 */
export async function startOpnameCountingAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("inventory.opname");
    const sessionId = uuid.parse(formData.get("sessionId"));

    await prisma.$transaction(async (tx) => {
      const session = await getSessionOrThrow(tx, user.companyId, sessionId);
      if (session.status !== "DRAFT") {
        throw new ActionError(
          "Hanya sesi berstatus DRAFT yang dapat dimulai.",
          "CONFLICT",
        );
      }

      // Serialize against concurrent stock mutations and other count starts.
      await lockWarehouseKeys(tx, user.companyId, [session.warehouseId]);

      const otherActive = await tx.stockOpnameSession.findFirst({
        where: {
          companyId: user.companyId,
          warehouseId: session.warehouseId,
          status: { in: ["COUNTING", "REVIEW"] },
          NOT: { id: session.id },
        },
        select: { opnameNumber: true },
      });
      if (otherActive) {
        throw new ActionError(
          `Gudang sudah memiliki sesi stock opname aktif (${otherActive.opnameNumber}).`,
          "CONFLICT",
        );
      }

      // Products in scope: active products, plus inactive products that still
      // hold stock in this warehouse. Expected qty comes from product_stocks
      // (0 when no balance row exists).
      const stocks = await tx.productStock.findMany({
        where: { companyId: user.companyId, warehouseId: session.warehouseId },
        select: { productId: true, quantity: true },
      });
      const stockByProduct = new Map(
        stocks.map((row) => [row.productId, row.quantity]),
      );

      const products = await tx.product.findMany({
        where: {
          companyId: user.companyId,
          OR: [
            { isActive: true },
            {
              id: {
                in: stocks
                  .filter((row) => row.quantity.gt(0))
                  .map((row) => row.productId),
              },
            },
          ],
        },
        select: { id: true },
        orderBy: { name: "asc" },
      });

      await tx.stockOpnameLine.createMany({
        data: products.map((product) => ({
          companyId: user.companyId,
          sessionId: session.id,
          productId: product.id,
          expectedQuantity:
            stockByProduct.get(product.id) ?? new Prisma.Decimal(0),
        })),
      });

      await tx.stockOpnameSession.update({
        where: { id: session.id },
        data: {
          status: "COUNTING",
          countingStartedAt: new Date(),
        },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "StockOpnameSession",
        entityId: session.id,
        description: `Stock opname ${session.opnameNumber} dimulai (${products.length} produk).`,
        before: { status: "DRAFT" },
        after: { status: "COUNTING", lineCount: products.length },
      });
    });

    revalidateOpname(sessionId);
    return { ok: true, message: "Penghitungan dimulai." };
  } catch (error) {
    if (error instanceof ActionError) {
      return { ok: false, error: error.message, code: error.code };
    }
    console.error("[start opname]", error);
    return { ok: false, error: "Gagal memulai stock opname." };
  }
}

const countSchema = z.object({
  sessionId: uuid,
  counts: z
    .string()
    .min(2)
    .transform((raw, ctx) => {
      try {
        return JSON.parse(raw) as unknown;
      } catch {
        ctx.addIssue({ code: "custom", message: "Data hitungan tidak valid." });
        return z.NEVER;
      }
    })
    .pipe(
      z
        .array(
          z.object({
            lineId: uuid,
            countedQuantity: z.coerce
              .number()
              .min(0, "Jumlah hitung tidak boleh negatif.")
              .max(1_000_000_000, "Jumlah hitung terlalu besar.")
              .multipleOf(0.001, "Maksimal 3 angka desimal."),
          }),
        )
        .min(1, "Minimal satu baris hitungan."),
    ),
});

/** COUNTING/REVIEW: save physical counts. Zero is a valid count. */
export async function updateOpnameCountsAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("inventory.opname");
    const parsed = countSchema.safeParse({
      sessionId: formData.get("sessionId"),
      counts: formData.get("counts"),
    });
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Data tidak valid.",
        code: "VALIDATION",
      };
    }

    const { sessionId, counts } = parsed.data;
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      const session = await getSessionOrThrow(tx, user.companyId, sessionId);
      if (session.status !== "COUNTING" && session.status !== "REVIEW") {
        throw new ActionError(
          "Hitungan hanya dapat diubah selama status COUNTING atau REVIEW.",
          "CONFLICT",
        );
      }

      let updated = 0;
      for (const count of counts) {
        const line = await tx.stockOpnameLine.findFirst({
          where: {
            id: count.lineId,
            sessionId: session.id,
            companyId: user.companyId,
          },
          select: { id: true },
        });
        if (!line) {
          throw new ActionError(
            "Salah satu baris hitungan tidak valid untuk sesi ini.",
            "VALIDATION",
          );
        }
        await tx.stockOpnameLine.update({
          where: { id: line.id },
          data: {
            countedQuantity: new Prisma.Decimal(count.countedQuantity),
            countedById: user.id,
            countedAt: now,
          },
        });
        updated += 1;
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "StockOpnameSession",
        entityId: session.id,
        description: `${updated} baris hitungan disimpan untuk ${session.opnameNumber}.`,
        metadata: { linesUpdated: updated, status: session.status },
      });
    });

    revalidateOpname(sessionId);
    return { ok: true, message: "Hitungan disimpan." };
  } catch (error) {
    if (error instanceof ActionError) {
      return { ok: false, error: error.message, code: error.code };
    }
    console.error("[update opname counts]", error);
    return { ok: false, error: "Gagal menyimpan hitungan." };
  }
}

/** COUNTING → REVIEW: requires every line to have a physical count. */
export async function submitOpnameForReviewAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("inventory.opname");
    const sessionId = uuid.parse(formData.get("sessionId"));

    await prisma.$transaction(async (tx) => {
      const session = await getSessionOrThrow(tx, user.companyId, sessionId);
      if (session.status !== "COUNTING") {
        throw new ActionError(
          "Hanya sesi berstatus COUNTING yang dapat diajukan untuk review.",
          "CONFLICT",
        );
      }

      const missing = await tx.stockOpnameLine.count({
        where: {
          sessionId: session.id,
          companyId: user.companyId,
          countedQuantity: null,
        },
      });
      if (missing > 0) {
        throw new ActionError(
          `${missing} produk belum memiliki jumlah hitung. Lengkapi seluruh hitungan terlebih dahulu.`,
          "BUSINESS",
        );
      }

      await tx.stockOpnameSession.update({
        where: { id: session.id },
        data: { status: "REVIEW", submittedAt: new Date() },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "SUBMIT",
        entityType: "StockOpnameSession",
        entityId: session.id,
        description: `Stock opname ${session.opnameNumber} diajukan untuk review.`,
        before: { status: "COUNTING" },
        after: { status: "REVIEW" },
      });
    });

    revalidateOpname(sessionId);
    return { ok: true, message: "Diajukan untuk review." };
  } catch (error) {
    if (error instanceof ActionError) {
      return { ok: false, error: error.message, code: error.code };
    }
    console.error("[submit opname]", error);
    return { ok: false, error: "Gagal mengajukan stock opname." };
  }
}

/**
 * REVIEW → POSTED: apply only the counted-vs-expected differences through the
 * shared stock engine, one ADJUSTMENT movement per changed product. The
 * warehouse stays locked for everyone else until this transaction commits.
 */
export async function postOpnameAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("inventory.opname.post");
    const sessionId = uuid.parse(formData.get("sessionId"));

    await prisma.$transaction(async (tx) => {
      const session = await getSessionOrThrow(tx, user.companyId, sessionId);

      // Atomic claim: only one concurrent post can win the REVIEW → POSTED
      // transition; a second attempt sees status already changed and fails.
      const claimed = await tx.stockOpnameSession.updateMany({
        where: {
          id: session.id,
          companyId: user.companyId,
          status: "REVIEW",
        },
        data: { status: "POSTED", postedAt: new Date(), postedById: user.id },
      });
      if (claimed.count === 0) {
        throw new ActionError(
          "Sesi ini sudah diposting atau statusnya berubah.",
          "CONFLICT",
        );
      }

      const lines = await tx.stockOpnameLine.findMany({
        where: { sessionId: session.id, companyId: user.companyId },
        select: {
          id: true,
          productId: true,
          expectedQuantity: true,
          countedQuantity: true,
        },
        orderBy: { productId: "asc" },
      });

      const missing = lines.filter((line) => line.countedQuantity === null);
      if (missing.length > 0) {
        throw new ActionError(
          "Masih ada produk tanpa jumlah hitung. Tidak dapat diposting.",
          "BUSINESS",
        );
      }

      await lockWarehouseKeys(tx, user.companyId, [session.warehouseId]);

      const affected: {
        productId: string;
        expected: number;
        counted: number;
        delta: number;
      }[] = [];

      for (const line of lines) {
        const counted = line.countedQuantity as Prisma.Decimal;

        // The physical count is authoritative: force the warehouse balance
        // to `counted` regardless of any drift since the snapshot. The
        // engine derives the true adjustment from the current balance.
        const balance = await applyStockDelta(tx, {
          companyId: user.companyId,
          productId: line.productId,
          warehouseId: session.warehouseId,
          setQuantity: counted,
          bypassOpnameLock: true,
          actor: user,
        });

        const delta = balance.newQuantity.sub(balance.previousQuantity);
        if (delta.eq(0)) continue;

        await tx.stockMovement.create({
          data: {
            companyId: user.companyId,
            productId: line.productId,
            movementType: "ADJUSTMENT",
            quantityDelta: balance.newQuantity.sub(
              balance.previousQuantity,
            ),
            previousQuantity: balance.previousQuantity,
            newQuantity: balance.newQuantity,
            reason: `Stock opname ${session.opnameNumber}`,
            referenceType: "STOCK_OPNAME",
            referenceId: session.id,
            warehouseId: session.warehouseId,
            createdById: user.id,
          },
        });

        affected.push({
          productId: line.productId,
          expected: Number(line.expectedQuantity),
          counted: Number(counted),
          delta: Number(delta),
        });
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "POST",
        entityType: "StockOpnameSession",
        entityId: session.id,
        description: `Stock opname ${session.opnameNumber} diposting: ${affected.length} produk disesuaikan.`,
        before: { status: "REVIEW" },
        after: { status: "POSTED" },
        metadata: {
          opnameNumber: session.opnameNumber,
          warehouseId: session.warehouseId,
          affectedProducts: affected.length,
          lines: affected.slice(0, 50).map((row) => ({
            productId: row.productId,
            expected: row.expected,
            counted: row.counted,
            delta: row.delta,
          })),
        },
      });
    });

    revalidateOpname(sessionId);
    revalidatePath("/inventory/movements");
    return { ok: true, message: "Stock opname diposting. Stok telah disesuaikan." };
  } catch (error) {
    if (error instanceof ActionError) {
      return { ok: false, error: error.message, code: error.code };
    }
    console.error("[post opname]", error);
    return { ok: false, error: "Gagal memposting stock opname." };
  }
}

/** DRAFT/COUNTING/REVIEW → CANCELLED. Never changes stock. */
export async function cancelOpnameAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("inventory.opname");
    const sessionId = uuid.parse(formData.get("sessionId"));

    await prisma.$transaction(async (tx) => {
      const session = await getSessionOrThrow(tx, user.companyId, sessionId);
      if (
        session.status !== "DRAFT" &&
        session.status !== "COUNTING" &&
        session.status !== "REVIEW"
      ) {
        throw new ActionError(
          "Hanya sesi DRAFT, COUNTING, atau REVIEW yang dapat dibatalkan.",
          "CONFLICT",
        );
      }

      await lockWarehouseKeys(tx, user.companyId, [session.warehouseId]);

      const claimed = await tx.stockOpnameSession.updateMany({
        where: {
          id: session.id,
          companyId: user.companyId,
          status: { in: ["DRAFT", "COUNTING", "REVIEW"] },
        },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancelledById: user.id,
        },
      });
      if (claimed.count === 0) {
        throw new ActionError(
          "Status sesi berubah. Muat ulang halaman.",
          "CONFLICT",
        );
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CANCEL",
        entityType: "StockOpnameSession",
        entityId: session.id,
        description: `Stock opname ${session.opnameNumber} dibatalkan.`,
        before: { status: session.status },
        after: { status: "CANCELLED" },
      });
    });

    revalidateOpname(sessionId);
    return { ok: true, message: "Sesi stock opname dibatalkan." };
  } catch (error) {
    if (error instanceof ActionError) {
      return { ok: false, error: error.message, code: error.code };
    }
    console.error("[cancel opname]", error);
    return { ok: false, error: "Gagal membatalkan stock opname." };
  }
}
