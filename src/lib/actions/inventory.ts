"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth-guards";
import { ActionError, type ActionResult } from "@/lib/errors";
import { formatQuantity } from "@/lib/format";
import {
  applyStockDelta,
  assertWarehousesNotCounting,
  lockWarehouseKeys,
} from "@/lib/stock";
import { auditActor, writeAuditLog } from "@/lib/audit";
import { assertWarehouseBranchAccess } from "@/lib/branch-access";
import {
  consumeCostOutbound,
  getCostingMethod,
  recordCostInbound,
} from "@/lib/costing";
import {
  normalizeUnitLabel,
  resolveUnit,
  toBaseQuantity,
  type UnitLike,
} from "@/lib/units";

const money = z.coerce
  .number()
  .min(0, "Nilai tidak boleh negatif.")
  .max(1_000_000_000_000, "Nilai terlalu besar.");

const quantity = z.coerce
  .number()
  .min(0, "Jumlah tidak boleh negatif.")
  .max(1_000_000_000, "Jumlah terlalu besar.");

const optionalId = z.preprocess(
  (value) =>
    typeof value === "string" && (value.trim() === "" || value === "none")
      ? undefined
      : value,
  z.string().uuid("Kategori tidak valid.").optional(),
);

const optionalText = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().max(500, "Maksimal 500 karakter.").optional(),
);

const unitRowSchema = z.object({
  id: z.string().uuid().optional(),
  unit: z
    .string()
    .trim()
    .min(1, "Nama satuan wajib diisi.")
    .max(20, "Nama satuan maksimal 20 karakter."),
  conversionFactor: z.coerce
    .number()
    .positive("Faktor konversi harus lebih dari 0.")
    .max(1_000_000, "Faktor konversi terlalu besar."),
  sellingPriceOverride: z.preprocess(
    (value) =>
      value === null || value === undefined || value === ""
        ? undefined
        : value,
    z.coerce
      .number()
      .min(0, "Harga jual tidak boleh negatif.")
      .max(1_000_000_000_000, "Harga jual terlalu besar.")
      .optional(),
  ),
  isActive: z.preprocess(
    (value) => value !== false && value !== "false" && value !== 0,
    z.boolean(),
  ),
  sortOrder: z.coerce.number().int().min(0).max(1000).default(0),
});

const unitsPayloadSchema = z.array(unitRowSchema).max(20, "Maksimal 20 satuan tambahan.");

function parseUnitsPayload(raw: FormDataEntryValue | null) {
  if (raw === null || raw === "") return { ok: true as const, units: [] as z.infer<typeof unitRowSchema>[] };
  let json: unknown;
  try {
    json = JSON.parse(String(raw));
  } catch {
    return {
      ok: false as const,
      error: "Data satuan bertingkat tidak valid.",
      fieldErrors: { units: ["Format data satuan tidak valid."] },
    };
  }
  const parsed = unitsPayloadSchema.safeParse(json);
  if (!parsed.success) {
    const flattened = parsed.error.flatten();
    return {
      ok: false as const,
      error: "Periksa kembali data satuan.",
      fieldErrors: { units: [flattened.formErrors[0] ?? "Data satuan tidak valid."] },
    };
  }
  return { ok: true as const, units: parsed.data };
}

/**
 * Validate tiered-unit rows against the base unit label. Returns an
 * ActionResult on failure or the cleaned rows on success.
 */
function validateUnitRows(
  rows: z.infer<typeof unitRowSchema>[],
  baseUnitLabel: string,
): { ok: true; rows: z.infer<typeof unitRowSchema>[] } | { ok: false; result: ActionResult } {
  const baseNormalized = normalizeUnitLabel(baseUnitLabel);
  const seen = new Set<string>();
  for (const row of rows) {
    const normalized = normalizeUnitLabel(row.unit);
    if (normalized === baseNormalized) {
      return {
        ok: false,
        result: {
          ok: false,
          error: `Satuan "${row.unit}" sama dengan satuan dasar produk.`,
          code: "VALIDATION",
          fieldErrors: { units: [`Satuan tidak boleh sama dengan satuan dasar (${baseUnitLabel}).`] },
        },
      };
    }
    if (seen.has(normalized)) {
      return {
        ok: false,
        result: {
          ok: false,
          error: `Satuan "${row.unit}" duplikat.`,
          code: "VALIDATION",
          fieldErrors: { units: [`Satuan "${row.unit}" ditulis lebih dari sekali.`] },
        },
      };
    }
    seen.add(normalized);
  }
  return { ok: true, rows };
}

const productSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Nama produk minimal 2 karakter.")
    .max(120, "Nama produk maksimal 120 karakter."),
  sku: z
    .string()
    .trim()
    .min(2, "SKU minimal 2 karakter.")
    .max(40, "SKU maksimal 40 karakter.")
    .regex(/^[A-Za-z0-9._-]+$/, "SKU hanya boleh berisi huruf, angka, titik, garis, dan garis bawah.")
    .transform((value) => value.toUpperCase()),
  categoryId: optionalId,
  unit: z.string().trim().min(1, "Satuan wajib diisi.").max(20),
  purchasePrice: money,
  sellingPrice: money,
  minimumStock: quantity,
  stockQuantity: quantity,
  taxCategory: z
    .enum(["STANDARD", "LUXURY", "EXEMPT", "NON_TAXABLE"])
    .default("STANDARD"),
  priceIncludesVat: z.preprocess(
    (value) => value === "on" || value === "true" || value === true,
    z.boolean(),
  ),
  isActive: z.preprocess(
    (value) => value === "on" || value === "true" || value === true,
    z.boolean(),
  ),
});

const updateProductSchema = productSchema.omit({ stockQuantity: true }).extend({
  productId: z.string().uuid("Produk tidak valid."),
});

const adjustSchema = z
  .object({
    productId: z.string().uuid("Produk tidak valid."),
    warehouseId: z.preprocess(
      (value) =>
        value === null ||
        (typeof value === "string" && (value.trim() === "" || value === "none"))
          ? undefined
          : value,
      z.string().uuid("Gudang tidak valid.").optional(),
    ),
    movementType: z.enum(["STOCK_IN", "STOCK_OUT", "ADJUSTMENT"]),
    quantity: quantity,
    unitId: z.preprocess(
      (value) =>
        value === null ||
        (typeof value === "string" && (value.trim() === "" || value === "base" || value === "none"))
          ? undefined
          : value,
      z.string().uuid("Satuan tidak valid.").optional(),
    ),
    unitCost: z.preprocess(
      (value) =>
        value === null ||
        (typeof value === "string" && value.trim() === "")
          ? undefined
          : value,
      z.coerce.number().positive("Harga pokok harus lebih dari 0.").optional(),
    ),
    reason: z
      .string()
      .trim()
      .min(3, "Alasan minimal 3 karakter.")
      .max(200, "Alasan maksimal 200 karakter."),
  })
  .refine(
    (value) => value.movementType === "ADJUSTMENT" || value.quantity > 0,
    { message: "Jumlah harus lebih dari 0.", path: ["quantity"] },
  );

const categorySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Nama kategori minimal 2 karakter.")
    .max(80, "Nama kategori maksimal 80 karakter."),
  description: optionalText,
  isActive: z.preprocess(
    (value) => value === "on" || value === "true" || value === true,
    z.boolean(),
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

async function syncProductUnits(
  tx: Prisma.TransactionClient,
  companyId: string,
  productId: string,
  rows: z.infer<typeof unitRowSchema>[],
) {
  const existing = await tx.productUnit.findMany({
    where: { companyId, productId },
    select: { id: true },
  });
  const submittedIds = new Set(
    rows.map((row) => row.id).filter((id): id is string => Boolean(id)),
  );

  // Rows absent from the payload are deactivated (never hard-deleted).
  const toDeactivate = existing
    .map((row) => row.id)
    .filter((id) => !submittedIds.has(id));
  if (toDeactivate.length > 0) {
    await tx.productUnit.updateMany({
      where: { companyId, productId, id: { in: toDeactivate } },
      data: { isActive: false },
    });
  }

  const existingIds = new Set(existing.map((row) => row.id));
  for (const [index, row] of rows.entries()) {
    const data = {
      companyId,
      productId,
      unit: row.unit,
      conversionFactor: new Prisma.Decimal(row.conversionFactor),
      sellingPriceOverride:
        row.sellingPriceOverride === undefined
          ? null
          : new Prisma.Decimal(row.sellingPriceOverride),
      isActive: row.isActive,
      sortOrder: row.sortOrder || index,
    };
    // Only trust ids that belong to this product — never update foreign rows.
    if (row.id && existingIds.has(row.id)) {
      await tx.productUnit.update({
        where: { id: row.id },
        data: {
          unit: data.unit,
          conversionFactor: data.conversionFactor,
          sellingPriceOverride: data.sellingPriceOverride,
          isActive: data.isActive,
          sortOrder: data.sortOrder,
        },
      });
    } else {
      await tx.productUnit.create({ data });
    }
  }
}

async function assertCategory(companyId: string, categoryId: string) {
  const category = await prisma.category.findFirst({
    where: { id: categoryId, companyId },
    select: { id: true },
  });
  if (!category) {
    throw new ActionError("Kategori tidak ditemukan.", "NOT_FOUND");
  }
}

function revalidateInventory(productId?: string) {
  revalidatePath("/inventory");
  revalidatePath("/inventory/categories");
  revalidatePath("/dashboard");
  if (productId) revalidatePath(`/inventory/${productId}`);
}

export async function createProductAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("inventory.manage");
    const parsed = productSchema.safeParse({
      name: formData.get("name"),
      sku: formData.get("sku"),
      categoryId: formData.get("categoryId"),
      unit: formData.get("unit"),
      purchasePrice: formData.get("purchasePrice"),
      sellingPrice: formData.get("sellingPrice"),
      minimumStock: formData.get("minimumStock"),
      stockQuantity: formData.get("stockQuantity"),
      taxCategory: formData.get("taxCategory") || "STANDARD",
      priceIncludesVat: formData.get("priceIncludesVat"),
      isActive: formData.get("isActive"),
      unitsJson: formData.get("unitsJson"),
    });

    if (!parsed.success) return validationError(parsed.error);

    const data = parsed.data;
    const unitsPayload = parseUnitsPayload(formData.get("unitsJson"));
    if (!unitsPayload.ok) {
      return {
        ok: false,
        error: unitsPayload.error,
        code: "VALIDATION",
        fieldErrors: unitsPayload.fieldErrors,
      };
    }
    const unitCheck = validateUnitRows(unitsPayload.units, data.unit);
    if (!unitCheck.ok) return unitCheck.result;
    if (data.categoryId) await assertCategory(user.companyId, data.categoryId);

    const duplicate = await prisma.product.findFirst({
      where: { companyId: user.companyId, sku: data.sku },
      select: { id: true },
    });
    if (duplicate) {
      return {
        ok: false,
        error: `SKU "${data.sku}" sudah digunakan produk lain.`,
        code: "CONFLICT",
        fieldErrors: { sku: ["SKU sudah digunakan."] },
      };
    }

    const product = await prisma.$transaction(async (tx) => {
      const warehouse = await tx.warehouse.findFirst({
        where: { companyId: user.companyId, isDefault: true, isActive: true },
        select: { id: true },
      });
      if (!warehouse) {
        throw new ActionError(
          "Belum ada gudang default aktif untuk menampung stok awal produk.",
          "CONFLICT",
        );
      }
      await assertWarehouseBranchAccess(tx, user, warehouse.id, {
        forWrite: true,
      });

      await lockWarehouseKeys(tx, user.companyId, [warehouse.id]);
      await assertWarehousesNotCounting(tx, user.companyId, [warehouse.id]);

      const created = await tx.product.create({
        data: {
          companyId: user.companyId,
          name: data.name,
          sku: data.sku,
          categoryId: data.categoryId ?? null,
          unit: data.unit,
          purchasePrice: new Prisma.Decimal(data.purchasePrice),
          sellingPrice: new Prisma.Decimal(data.sellingPrice),
          stockQuantity: new Prisma.Decimal(data.stockQuantity),
          minimumStock: new Prisma.Decimal(data.minimumStock),
          isActive: data.isActive,
          taxCategory: data.taxCategory,
          priceIncludesVat: data.priceIncludesVat,
        },
        select: { id: true, name: true },
      });

      await tx.productStock.create({
        data: {
          companyId: user.companyId,
          productId: created.id,
          warehouseId: warehouse.id,
          quantity: new Prisma.Decimal(data.stockQuantity),
        },
      });

      if (data.stockQuantity > 0) {
        await tx.stockMovement.create({
          data: {
            companyId: user.companyId,
            productId: created.id,
            movementType: "STOCK_IN",
            quantityDelta: new Prisma.Decimal(data.stockQuantity),
            previousQuantity: new Prisma.Decimal(0),
            newQuantity: new Prisma.Decimal(data.stockQuantity),
            reason: "Stok awal produk",
            referenceType: "PRODUCT_CREATE",
            referenceId: created.id,
            warehouseId: warehouse.id,
            createdById: user.id,
          },
        });

        await recordCostInbound(tx, {
          companyId: user.companyId,
          productId: created.id,
          quantity: new Prisma.Decimal(data.stockQuantity),
          unitCost: new Prisma.Decimal(data.purchasePrice),
          sourceType: "OPENING",
          sourceId: created.id,
        });
      }

      await syncProductUnits(tx, user.companyId, created.id, unitCheck.rows);

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CREATE",
        entityType: "Product",
        entityId: created.id,
        description: `Produk "${created.name}" (${data.sku}) ditambahkan.`,
        after: {
          sku: data.sku,
          name: data.name,
          categoryId: data.categoryId ?? null,
          unit: data.unit,
          purchasePrice: data.purchasePrice,
          sellingPrice: data.sellingPrice,
          minimumStock: data.minimumStock,
          stockQuantity: data.stockQuantity,
          isActive: data.isActive,
          units: unitCheck.rows.map((row) => ({
            unit: row.unit,
            conversionFactor: row.conversionFactor,
            sellingPriceOverride: row.sellingPriceOverride ?? null,
            isActive: row.isActive,
          })),
        },
      });

      return created;
    });

    revalidateInventory(product.id);
    return {
      ok: true,
      id: product.id,
      message: `Produk "${product.name}" berhasil ditambahkan.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updateProductAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("inventory.manage");
    const parsed = updateProductSchema.safeParse({
      productId: formData.get("productId"),
      name: formData.get("name"),
      sku: formData.get("sku"),
      categoryId: formData.get("categoryId"),
      unit: formData.get("unit"),
      purchasePrice: formData.get("purchasePrice"),
      sellingPrice: formData.get("sellingPrice"),
      minimumStock: formData.get("minimumStock"),
      taxCategory: formData.get("taxCategory") || "STANDARD",
      priceIncludesVat: formData.get("priceIncludesVat"),
      isActive: formData.get("isActive"),
      unitsJson: formData.get("unitsJson"),
    });

    if (!parsed.success) return validationError(parsed.error);

    const data = parsed.data;
    const unitsPayload = parseUnitsPayload(formData.get("unitsJson"));
    if (!unitsPayload.ok) {
      return {
        ok: false,
        error: unitsPayload.error,
        code: "VALIDATION",
        fieldErrors: unitsPayload.fieldErrors,
      };
    }
    const unitCheck = validateUnitRows(unitsPayload.units, data.unit);
    if (!unitCheck.ok) return unitCheck.result;

    const existing = await prisma.product.findFirst({
      where: { id: data.productId, companyId: user.companyId },
      select: {
        id: true,
        name: true,
        sku: true,
        categoryId: true,
        unit: true,
        purchasePrice: true,
        sellingPrice: true,
        minimumStock: true,
        isActive: true,
        taxCategory: true,
        priceIncludesVat: true,
        stockQuantity: true,
        productUnits: {
          select: {
            unit: true,
            conversionFactor: true,
            sellingPriceOverride: true,
            isActive: true,
          },
        },
        _count: { select: { saleItems: true, stockMovements: true } },
      },
    });
    if (!existing) {
      throw new ActionError("Produk tidak ditemukan.", "NOT_FOUND");
    }

    // Base unit is an established attribute: changing it is only safe when
    // the product has no stock and no transaction history.
    if (data.unit !== existing.unit) {
      const hasHistory =
        !existing.stockQuantity.isZero() ||
        existing._count.saleItems > 0 ||
        existing._count.stockMovements > 0;
      if (hasHistory) {
        return {
          ok: false,
          error:
            "Satuan dasar tidak dapat diubah karena produk sudah memiliki stok atau riwayat transaksi.",
          code: "CONFLICT",
          fieldErrors: {
            unit: ["Satuan dasar terkunci setelah produk memiliki stok atau transaksi."],
          },
        };
      }
    }

    if (data.categoryId) await assertCategory(user.companyId, data.categoryId);

    const duplicate = await prisma.product.findFirst({
      where: {
        companyId: user.companyId,
        sku: data.sku,
        NOT: { id: data.productId },
      },
      select: { id: true },
    });
    if (duplicate) {
      return {
        ok: false,
        error: `SKU "${data.sku}" sudah digunakan produk lain.`,
        code: "CONFLICT",
        fieldErrors: { sku: ["SKU sudah digunakan."] },
      };
    }

    await prisma.$transaction(async (tx) => {
      await tx.product.update({
        where: { id: data.productId },
        data: {
          name: data.name,
          sku: data.sku,
          categoryId: data.categoryId ?? null,
          unit: data.unit,
          purchasePrice: new Prisma.Decimal(data.purchasePrice),
          sellingPrice: new Prisma.Decimal(data.sellingPrice),
          minimumStock: new Prisma.Decimal(data.minimumStock),
          isActive: data.isActive,
          taxCategory: data.taxCategory,
          priceIncludesVat: data.priceIncludesVat,
        },
      });
      await syncProductUnits(tx, user.companyId, data.productId, unitCheck.rows);

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "Product",
        entityId: data.productId,
        description: `Produk "${data.name}" (${data.sku}) diperbarui.`,
        before: {
          sku: existing.sku,
          name: existing.name,
          categoryId: existing.categoryId,
          unit: existing.unit,
          purchasePrice: Number(existing.purchasePrice),
          sellingPrice: Number(existing.sellingPrice),
          minimumStock: Number(existing.minimumStock),
          isActive: existing.isActive,
          taxCategory: existing.taxCategory,
          priceIncludesVat: existing.priceIncludesVat,
          units: existing.productUnits,
        },
        after: {
          sku: data.sku,
          name: data.name,
          categoryId: data.categoryId ?? null,
          unit: data.unit,
          purchasePrice: data.purchasePrice,
          sellingPrice: data.sellingPrice,
          minimumStock: data.minimumStock,
          isActive: data.isActive,
          taxCategory: data.taxCategory,
          priceIncludesVat: data.priceIncludesVat,
          units: unitCheck.rows.map((row) => ({
            unit: row.unit,
            conversionFactor: row.conversionFactor,
            sellingPriceOverride: row.sellingPriceOverride ?? null,
            isActive: row.isActive,
          })),
        },
      });
    });

    revalidateInventory(data.productId);
    return { ok: true, id: data.productId, message: "Perubahan produk disimpan." };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function adjustStockAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("inventory.manage");
    const parsed = adjustSchema.safeParse({
      productId: formData.get("productId"),
      warehouseId: formData.get("warehouseId"),
      movementType: formData.get("movementType"),
      quantity: formData.get("quantity"),
      unitId: formData.get("unitId"),
      unitCost: formData.get("unitCost"),
      reason: formData.get("reason"),
    });

    if (!parsed.success) return validationError(parsed.error);

    const data = parsed.data;
    const entered = new Prisma.Decimal(data.quantity);

    const result = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: data.productId, companyId: user.companyId },
        select: {
          id: true,
          name: true,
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
      if (!product) {
        throw new ActionError("Produk tidak ditemukan.", "NOT_FOUND");
      }

      const resolved = resolveUnit(
        product.unit,
        product.productUnits as UnitLike[],
        data.unitId,
      );
      if (!resolved) {
        throw new ActionError("Satuan tidak ditemukan atau sudah nonaktif.", "NOT_FOUND");
      }

      const baseAmount = toBaseQuantity(entered, resolved.factor);
      if (baseAmount === null) {
        throw new ActionError(
          "Jumlah tidak dapat dikonversi tepat ke satuan dasar (maksimal 3 angka desimal).",
          "VALIDATION",
        );
      }
      const amount = baseAmount;

      const warehouse = await tx.warehouse.findFirst({
        where: data.warehouseId
          ? { id: data.warehouseId, companyId: user.companyId, isActive: true }
          : { companyId: user.companyId, isDefault: true, isActive: true },
        select: { id: true, name: true },
      });
      if (!warehouse) {
        throw new ActionError(
          data.warehouseId
            ? "Gudang tidak ditemukan atau sudah nonaktif."
            : "Belum ada gudang default aktif untuk mencatat penyesuaian stok.",
          "NOT_FOUND",
        );
      }

      await lockWarehouseKeys(tx, user.companyId, [warehouse.id]);

      const stock = await tx.productStock.findUnique({
        where: {
          companyId_productId_warehouseId: {
            companyId: user.companyId,
            productId: product.id,
            warehouseId: warehouse.id,
          },
        },
        select: { quantity: true },
      });
      const previous = stock?.quantity ?? new Prisma.Decimal(0);

      let next: Prisma.Decimal;
      if (data.movementType === "STOCK_IN") {
        next = previous.add(amount);
      } else if (data.movementType === "STOCK_OUT") {
        next = previous.sub(amount);
      } else {
        next = amount;
      }

      if (next.lt(0)) {
        throw new ActionError(
          `Stok tidak mencukupi. Stok ${warehouse.name} saat ini ${formatQuantity(previous, product.unit)}.`,
          "BUSINESS",
        );
      }

      if (data.movementType === "ADJUSTMENT" && next.eq(previous)) {
        throw new ActionError(
          "Jumlah stok baru sama dengan stok saat ini. Tidak ada perubahan yang dicatat.",
          "BUSINESS",
        );
      }

      const balance = await applyStockDelta(tx, {
        companyId: user.companyId,
        productId: product.id,
        warehouseId: warehouse.id,
        ...(data.movementType === "ADJUSTMENT"
          ? { setQuantity: amount }
          : {
              delta:
                data.movementType === "STOCK_IN" ? amount : amount.neg(),
            }),
        actor: user,
      });

      const movement = await tx.stockMovement.create({
        data: {
          companyId: user.companyId,
          productId: product.id,
          movementType: data.movementType,
          quantityDelta: balance.newQuantity.sub(balance.previousQuantity),
          previousQuantity: balance.previousQuantity,
          newQuantity: balance.newQuantity,
          reason: data.reason,
          referenceType: "MANUAL",
          warehouseId: warehouse.id,
          createdById: user.id,
        },
        select: { id: true },
      });

      // Cost integration: positive deltas need an explicit unit cost under
      // FIFO/WEIGHTED_AVERAGE (never silently defaulted); negative deltas
      // consume cost records. LAST_COST remains a no-op.
      const stockDelta = balance.newQuantity.sub(balance.previousQuantity);
      const method = await getCostingMethod(tx, user.companyId);
      if (method !== "LAST_COST" && !stockDelta.eq(0)) {
        if (stockDelta.gt(0)) {
          if (data.unitCost === undefined) {
            throw new ActionError(
              "Harga pokok satuan wajib diisi untuk penambahan stok saat metode costing FIFO/Rata-rata aktif.",
              "VALIDATION",
            );
          }
          await recordCostInbound(tx, {
            companyId: user.companyId,
            productId: product.id,
            quantity: stockDelta,
            unitCost: new Prisma.Decimal(data.unitCost),
            sourceType: "STOCK_IN",
            sourceId: movement.id,
          });
        } else {
          await consumeCostOutbound(tx, {
            companyId: user.companyId,
            productId: product.id,
            quantity: stockDelta.neg(),
            referenceType: "MANUAL",
            referenceId: movement.id,
          });
        }
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "Product",
        entityId: product.id,
        description: `Stok ${product.name} disesuaikan (${data.movementType}).`,
        before: {
          warehouseId: warehouse.id,
          stockQuantity: Number(previous),
        },
        after: {
          warehouseId: warehouse.id,
          stockQuantity: Number(balance.newQuantity),
        },
        metadata: {
          movementId: movement.id,
          movementType: data.movementType,
          warehouseName: warehouse.name,
          reason: data.reason,
          enteredQuantity: Number(entered),
          unit: resolved.label,
        },
      });

      return {
        name: product.name,
        newQuantity: balance.newQuantity,
        unit: product.unit,
      };
    });

    revalidateInventory(data.productId);
    return {
      ok: true,
      id: data.productId,
      message: `Stok ${result.name} diperbarui menjadi ${formatQuantity(result.newQuantity, result.unit)}.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function createCategoryAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("inventory.manage");
    const parsed = categorySchema.safeParse({
      name: formData.get("name"),
      description: formData.get("description"),
      isActive: formData.get("isActive") ?? "on",
    });
    if (!parsed.success) return validationError(parsed.error);

    const duplicate = await prisma.category.findFirst({
      where: { companyId: user.companyId, name: parsed.data.name },
      select: { id: true },
    });
    if (duplicate) {
      return {
        ok: false,
        error: "Nama kategori sudah digunakan.",
        code: "CONFLICT",
        fieldErrors: { name: ["Nama kategori sudah digunakan."] },
      };
    }

    const category = await prisma.$transaction(async (tx) => {
      const created = await tx.category.create({
        data: {
          companyId: user.companyId,
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          isActive: parsed.data.isActive,
        },
        select: { id: true, name: true },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CREATE",
        entityType: "Category",
        entityId: created.id,
        description: `Kategori "${created.name}" ditambahkan.`,
        after: {
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          isActive: parsed.data.isActive,
        },
      });

      return created;
    });

    revalidateInventory();
    return { ok: true, id: category.id, message: `Kategori "${category.name}" ditambahkan.` };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updateCategoryAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("inventory.manage");
    const categoryId = formData.get("categoryId");
    if (typeof categoryId !== "string" || !categoryId) {
      throw new ActionError("Kategori tidak valid.", "VALIDATION");
    }

    const parsed = categorySchema.safeParse({
      name: formData.get("name"),
      description: formData.get("description"),
      isActive: formData.get("isActive"),
    });
    if (!parsed.success) return validationError(parsed.error);

    const existing = await prisma.category.findFirst({
      where: { id: categoryId, companyId: user.companyId },
      select: {
        id: true,
        name: true,
        description: true,
        isActive: true,
      },
    });
    if (!existing) throw new ActionError("Kategori tidak ditemukan.", "NOT_FOUND");

    const duplicate = await prisma.category.findFirst({
      where: {
        companyId: user.companyId,
        name: parsed.data.name,
        NOT: { id: categoryId },
      },
      select: { id: true },
    });
    if (duplicate) {
      return {
        ok: false,
        error: "Nama kategori sudah digunakan.",
        code: "CONFLICT",
        fieldErrors: { name: ["Nama kategori sudah digunakan."] },
      };
    }

    await prisma.$transaction(async (tx) => {
      await tx.category.update({
        where: { id: categoryId },
        data: {
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          isActive: parsed.data.isActive,
        },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "Category",
        entityId: categoryId,
        description: `Kategori "${parsed.data.name}" diperbarui.`,
        before: {
          name: existing.name,
          description: existing.description,
          isActive: existing.isActive,
        },
        after: {
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          isActive: parsed.data.isActive,
        },
      });
    });

    revalidateInventory();
    return { ok: true, id: categoryId, message: "Kategori diperbarui." };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function deleteCategoryAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("inventory.manage");
    const categoryId = formData.get("categoryId");
    if (typeof categoryId !== "string" || !categoryId) {
      throw new ActionError("Kategori tidak valid.", "VALIDATION");
    }

    const category = await prisma.category.findFirst({
      where: { id: categoryId, companyId: user.companyId },
      select: {
        id: true,
        name: true,
        description: true,
        isActive: true,
        _count: { select: { products: true } },
      },
    });
    if (!category) throw new ActionError("Kategori tidak ditemukan.", "NOT_FOUND");

    if (category._count.products > 0) {
      throw new ActionError(
        `Kategori "${category.name}" masih digunakan oleh ${category._count.products} produk. Pindahkan produk terlebih dahulu.`,
        "BUSINESS",
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.category.delete({ where: { id: categoryId } });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "DELETE",
        entityType: "Category",
        entityId: categoryId,
        description: `Kategori "${category.name}" dihapus.`,
        before: {
          name: category.name,
          description: category.description,
          isActive: category.isActive,
        },
      });
    });

    revalidateInventory();
    return { ok: true, message: `Kategori "${category.name}" dihapus.` };
  } catch (error) {
    return handleActionError(error);
  }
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
  console.error("[inventory action]", error);
  return {
    ok: false,
    error: "Terjadi kesalahan pada server. Silakan coba lagi.",
    code: "BUSINESS",
  };
}
