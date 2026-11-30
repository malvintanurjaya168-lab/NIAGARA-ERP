"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth-guards";
import { auditActor, writeAuditLog } from "@/lib/audit";
import { ActionError, type ActionResult } from "@/lib/errors";

const partnerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Nama mitra minimal 2 karakter.")
    .max(150, "Nama mitra maksimal 150 karakter."),
  code: z.preprocess(
    (value) => (value === null || value === "" ? undefined : value),
    z
      .string()
      .trim()
      .max(30, "Kode mitra maksimal 30 karakter.")
      .regex(/^[A-Za-z0-9.\-_]+$/, "Kode mitra hanya boleh berisi huruf, angka, titik, garis, dan garis bawah.")
      .optional(),
  ),
  partnerType: z.enum(["CUSTOMER", "SUPPLIER", "BOTH"], {
    error: "Jenis mitra tidak valid.",
  }),
  phone: z.preprocess(
    (value) => (value === null || value === "" ? undefined : value),
    z.string().trim().max(30, "Nomor telepon maksimal 30 karakter.").optional(),
  ),
  email: z.preprocess(
    (value) => (value === null || value === "" ? undefined : value),
    z.string().trim().email("Format email tidak valid.").max(150).optional(),
  ),
  address: z.preprocess(
    (value) => (value === null || value === "" ? undefined : value),
    z.string().trim().max(300, "Alamat maksimal 300 karakter.").optional(),
  ),
  notes: z.preprocess(
    (value) => (value === null || value === "" ? undefined : value),
    z.string().trim().max(1000, "Catatan maksimal 1000 karakter.").optional(),
  ),
  npwp: z.preprocess(
    (value) => (value === null || value === "" ? undefined : value),
    z
      .string()
      .trim()
      .max(30, "NPWP maksimal 30 karakter.")
      .regex(/^[0-9.\-]+$/, "Format NPWP tidak valid.")
      .optional(),
  ),
  pph23Exempt: z.preprocess(
    (value) => value === "on" || value === "true" || value === true,
    z.boolean(),
  ),
});

const updatePartnerSchema = partnerSchema.extend({
  partnerId: z.string().uuid("Mitra tidak valid."),
});

const partnerIdSchema = z.string().uuid("Mitra tidak valid.");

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

function revalidatePartners() {
  revalidatePath("/partners");
}

async function assertNoDuplicateCode(
  companyId: string,
  code: string,
  excludeId?: string,
) {
  const duplicate = await prisma.businessPartner.findFirst({
    where: {
      companyId,
      code,
      ...(excludeId ? { NOT: { id: excludeId } } : {}),
    },
    select: { id: true },
  });
  if (duplicate) {
    return {
      ok: false as const,
      error: `Kode mitra "${code}" sudah digunakan.`,
      code: "CONFLICT" as const,
      fieldErrors: { code: ["Kode mitra sudah digunakan."] },
    };
  }
  return null;
}

export async function createPartnerAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("partners.manage");
    const parsed = partnerSchema.safeParse({
      name: formData.get("name"),
      code: formData.get("code"),
      partnerType: formData.get("partnerType"),
      phone: formData.get("phone"),
      email: formData.get("email"),
      address: formData.get("address"),
      notes: formData.get("notes"),
      npwp: formData.get("npwp"),
      pph23Exempt: formData.get("pph23Exempt"),
    });
    if (!parsed.success) return validationError(parsed.error);

    const data = parsed.data;

    if (data.code) {
      const conflict = await assertNoDuplicateCode(user.companyId, data.code);
      if (conflict) return conflict;
    }

    const partner = await prisma.$transaction(async (tx) => {
      const created = await tx.businessPartner.create({
        data: {
          companyId: user.companyId,
          name: data.name,
          code: data.code || null,
          partnerType: data.partnerType,
          phone: data.phone || null,
          email: data.email || null,
          address: data.address || null,
          notes: data.notes || null,
          npwp: data.npwp || null,
          pph23Exempt: data.pph23Exempt,
          isActive: true,
        },
        select: { id: true, name: true },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CREATE",
        entityType: "BusinessPartner",
        entityId: created.id,
        description: `Mitra "${created.name}" ditambahkan.`,
        after: {
          name: data.name,
          code: data.code || null,
          partnerType: data.partnerType,
          phone: data.phone || null,
          email: data.email || null,
          address: data.address || null,
          notes: data.notes || null,
          npwp: data.npwp || null,
          pph23Exempt: data.pph23Exempt,
          isActive: true,
        },
      });

      return created;
    });

    revalidatePartners();
    return {
      ok: true,
      id: partner.id,
      message: `Mitra "${partner.name}" berhasil ditambahkan.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updatePartnerAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("partners.manage");
    const parsed = updatePartnerSchema.safeParse({
      partnerId: formData.get("partnerId"),
      name: formData.get("name"),
      code: formData.get("code"),
      partnerType: formData.get("partnerType"),
      phone: formData.get("phone"),
      email: formData.get("email"),
      address: formData.get("address"),
      notes: formData.get("notes"),
      npwp: formData.get("npwp"),
      pph23Exempt: formData.get("pph23Exempt"),
    });
    if (!parsed.success) return validationError(parsed.error);

    const data = parsed.data;

    const existing = await prisma.businessPartner.findFirst({
      where: { id: data.partnerId, companyId: user.companyId },
      select: {
        id: true,
        name: true,
        code: true,
        partnerType: true,
        phone: true,
        email: true,
        address: true,
        notes: true,
        npwp: true,
        pph23Exempt: true,
      },
    });
    if (!existing) {
      throw new ActionError("Mitra tidak ditemukan.", "NOT_FOUND");
    }

    if (data.code) {
      const conflict = await assertNoDuplicateCode(
        user.companyId,
        data.code,
        data.partnerId,
      );
      if (conflict) return conflict;
    }

    const partner = await prisma.$transaction(async (tx) => {
      const updated = await tx.businessPartner.update({
        where: { id: data.partnerId },
        data: {
          name: data.name,
          code: data.code || null,
          partnerType: data.partnerType,
          phone: data.phone || null,
          email: data.email || null,
          address: data.address || null,
          notes: data.notes || null,
          npwp: data.npwp || null,
          pph23Exempt: data.pph23Exempt,
        },
        select: { id: true, name: true },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "BusinessPartner",
        entityId: data.partnerId,
        description: `Mitra "${updated.name}" diperbarui.`,
        before: {
          name: existing.name,
          code: existing.code,
          partnerType: existing.partnerType,
          phone: existing.phone,
          email: existing.email,
          address: existing.address,
          notes: existing.notes,
          npwp: existing.npwp,
          pph23Exempt: existing.pph23Exempt,
        },
        after: {
          name: data.name,
          code: data.code || null,
          partnerType: data.partnerType,
          phone: data.phone || null,
          email: data.email || null,
          address: data.address || null,
          notes: data.notes || null,
          npwp: data.npwp || null,
          pph23Exempt: data.pph23Exempt,
        },
      });

      return updated;
    });

    revalidatePartners();
    return {
      ok: true,
      id: partner.id,
      message: `Mitra "${partner.name}" berhasil diperbarui.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function activatePartnerAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("partners.manage");
    const parsed = partnerIdSchema.safeParse(formData.get("partnerId"));
    if (!parsed.success) return validationError(parsed.error);

    const partner = await prisma.businessPartner.findFirst({
      where: { id: parsed.data, companyId: user.companyId },
      select: { id: true, name: true, isActive: true },
    });
    if (!partner) {
      throw new ActionError("Mitra tidak ditemukan.", "NOT_FOUND");
    }
    if (partner.isActive) {
      throw new ActionError("Mitra sudah aktif.", "CONFLICT");
    }

    await prisma.$transaction(async (tx) => {
      await tx.businessPartner.update({
        where: { id: partner.id },
        data: { isActive: true },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "ACTIVATE",
        entityType: "BusinessPartner",
        entityId: partner.id,
        description: `Mitra "${partner.name}" diaktifkan kembali.`,
        before: { isActive: false },
        after: { isActive: true },
      });
    });

    revalidatePartners();
    return {
      ok: true,
      id: partner.id,
      message: `Mitra "${partner.name}" diaktifkan kembali.`,
    };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function deactivatePartnerAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("partners.manage");
    const parsed = partnerIdSchema.safeParse(formData.get("partnerId"));
    if (!parsed.success) return validationError(parsed.error);

    const partner = await prisma.businessPartner.findFirst({
      where: { id: parsed.data, companyId: user.companyId },
      select: { id: true, name: true, isActive: true },
    });
    if (!partner) {
      throw new ActionError("Mitra tidak ditemukan.", "NOT_FOUND");
    }
    if (!partner.isActive) {
      throw new ActionError("Mitra sudah nonaktif.", "CONFLICT");
    }

    await prisma.$transaction(async (tx) => {
      await tx.businessPartner.update({
        where: { id: partner.id },
        data: { isActive: false },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "DEACTIVATE",
        entityType: "BusinessPartner",
        entityId: partner.id,
        description: `Mitra "${partner.name}" dinonaktifkan.`,
        before: { isActive: true },
        after: { isActive: false },
      });
    });

    revalidatePartners();
    return {
      ok: true,
      id: partner.id,
      message: `Mitra "${partner.name}" dinonaktifkan.`,
    };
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
        error: "Kode mitra sudah digunakan.",
        code: "CONFLICT",
      };
    }
    if (error.code === "P2025") {
      return { ok: false, error: "Data tidak ditemukan.", code: "NOT_FOUND" };
    }
  }
  console.error("[partners action]", error);
  return {
    ok: false,
    error: "Terjadi kesalahan pada server. Silakan coba lagi.",
    code: "BUSINESS",
  };
}
