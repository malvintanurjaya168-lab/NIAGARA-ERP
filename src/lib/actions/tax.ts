"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth-guards";
import { ActionError, type ActionResult } from "@/lib/errors";
import { auditActor, writeAuditLog } from "@/lib/audit";
import { postJournal, reverseJournal } from "@/lib/journal";
import {
  TAX_MAPPING_ACCOUNT_TYPE,
  TAX_MAPPING_PURPOSES,
  getTaxRules,
  requireTaxAccount,
} from "@/lib/tax/accounts";
import {
  PTKP_STATUSES,
  RECIPIENT_TYPES,
  calculatePph21Annual,
  calculatePphFinal,
  calculatePpnPeriod,
  calculateTerHarian,
  calculateTerMonthly,
  resolveRule,
  round2,
  terCategoryForPtkp,
  D,
} from "@/lib/tax/engine";

const uuid = z.string().uuid();

function validationError(): ActionResult {
  return { ok: false, error: "Periksa kembali data yang Anda masukkan.", code: "VALIDATION" };
}

function handleActionError(error: unknown): ActionResult {
  if (error instanceof ActionError) {
    return { ok: false, error: error.message, code: error.code };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return { ok: false, error: "Data sudah ada atau duplikat.", code: "CONFLICT" };
    }
    if (error.code === "P2025") {
      return { ok: false, error: "Data tidak ditemukan.", code: "NOT_FOUND" };
    }
  }
  console.error("[tax action]", error);
  return { ok: false, error: "Terjadi kesalahan pada server. Silakan coba lagi.", code: "BUSINESS" };
}

const periodSchema = z.string().regex(/^\d{4}-\d{2}$/, "Format periode YYYY-MM.");

function periodStart(period: string): Date {
  return new Date(`${period}-01T00:00:00.000Z`);
}

function periodEnd(period: string): Date {
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1) - 1);
}

// ---------------------------------------------------------------------------
// Company tax profile
// ---------------------------------------------------------------------------

const taxProfileSchema = z.object({
  legalForm: z.string().max(60).optional().or(z.literal("")),
  npwp: z.string().max(60).optional().or(z.literal("")),
  pkpStatus: z.boolean(),
  pkpEffectiveDate: z.string().optional().or(z.literal("")),
  pphFinalRegime: z.enum(["", "FINAL_UMKM"]).optional(),
  pphFinalEntityType: z.enum(["", "WP_OP", "PT_OP", "KOPERASI"]).optional(),
  pphFinalRegistrationDate: z.string().optional().or(z.literal("")),
  pphFinalExternalTurnoverConfirmed: z.boolean(),
  pphFinalExternalTurnoverYtd: z.coerce.number().min(0).optional(),
  pphFinalSpouseTurnoverYtd: z.coerce.number().min(0).optional(),
  pphFinalNotes: z.string().max(4000).optional().or(z.literal("")),
});

export async function saveTaxProfileAction(
  _prev: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof taxProfileSchema>;
  try {
    parsed = taxProfileSchema.parse({
      legalForm: formData.get("legalForm"),
      npwp: formData.get("npwp"),
      pkpStatus: formData.get("pkpStatus") === "on" || formData.get("pkpStatus") === "true",
      pkpEffectiveDate: formData.get("pkpEffectiveDate"),
      pphFinalRegime: formData.get("pphFinalRegime"),
      pphFinalEntityType: formData.get("pphFinalEntityType"),
      pphFinalRegistrationDate: formData.get("pphFinalRegistrationDate"),
      pphFinalExternalTurnoverConfirmed:
        formData.get("pphFinalExternalTurnoverConfirmed") === "on" ||
        formData.get("pphFinalExternalTurnoverConfirmed") === "true",
      pphFinalExternalTurnoverYtd: formData.get("pphFinalExternalTurnoverYtd") || undefined,
      pphFinalSpouseTurnoverYtd: formData.get("pphFinalSpouseTurnoverYtd") || undefined,
      pphFinalNotes: formData.get("pphFinalNotes"),
    });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError();
    throw error;
  }

  try {
    const user = await requireActionUser("tax.configure");
    const data = {
      legalForm: parsed.legalForm || null,
      npwp: parsed.npwp || null,
      pkpStatus: parsed.pkpStatus,
      pkpEffectiveDate: parsed.pkpEffectiveDate ? new Date(parsed.pkpEffectiveDate) : null,
      pphFinalRegime: parsed.pphFinalRegime === "FINAL_UMKM" ? "FINAL_UMKM" : null,
      pphFinalEntityType:
        parsed.pphFinalEntityType === "WP_OP" ||
        parsed.pphFinalEntityType === "PT_OP" ||
        parsed.pphFinalEntityType === "KOPERASI"
          ? parsed.pphFinalEntityType
          : null,
      pphFinalRegistrationDate: parsed.pphFinalRegistrationDate
        ? new Date(parsed.pphFinalRegistrationDate)
        : null,
      pphFinalExternalTurnoverConfirmed: parsed.pphFinalExternalTurnoverConfirmed,
      pphFinalExternalTurnoverYtd:
        parsed.pphFinalExternalTurnoverYtd !== undefined
          ? new Prisma.Decimal(parsed.pphFinalExternalTurnoverYtd)
          : null,
      pphFinalSpouseTurnoverYtd:
        parsed.pphFinalSpouseTurnoverYtd !== undefined
          ? new Prisma.Decimal(parsed.pphFinalSpouseTurnoverYtd)
          : null,
      pphFinalNotes: parsed.pphFinalNotes || null,
      isActive: true,
    };

    await prisma.$transaction(async (tx) => {
      const existing = await tx.companyTaxProfile.findUnique({
        where: { companyId: user.companyId },
        select: { id: true },
      });
      if (existing) {
        await tx.companyTaxProfile.update({ where: { id: existing.id }, data });
      } else {
        await tx.companyTaxProfile.create({
          data: { companyId: user.companyId, ...data },
        });
      }
      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: existing ? "UPDATE" : "CREATE",
        entityType: "CompanyTaxProfile",
        entityId: user.companyId,
        description: "Profil pajak perusahaan diperbarui.",
        after: {
          legalForm: data.legalForm,
          pkpStatus: data.pkpStatus,
          pphFinalRegime: data.pphFinalRegime,
          pphFinalEntityType: data.pphFinalEntityType,
        },
      });
    });

    revalidatePath("/settings/tax");
    revalidatePath("/tax");
    return { ok: true, message: "Profil pajak disimpan." };
  } catch (error) {
    return handleActionError(error);
  }
}

// ---------------------------------------------------------------------------
// Tax account mappings
// ---------------------------------------------------------------------------

const taxMappingSchema = z.object({
  purpose: z.enum(TAX_MAPPING_PURPOSES),
  accountId: uuid,
});

export async function saveTaxAccountMappingAction(
  _prev: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof taxMappingSchema>;
  try {
    parsed = taxMappingSchema.parse({
      purpose: formData.get("purpose"),
      accountId: formData.get("accountId"),
    });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError();
    throw error;
  }

  try {
    const user = await requireActionUser("tax.configure");
    const expectedType = TAX_MAPPING_ACCOUNT_TYPE[parsed.purpose];

    await prisma.$transaction(async (tx) => {
      const account = await tx.account.findFirst({
        where: { companyId: user.companyId, id: parsed.accountId },
        select: { id: true, type: true, isActive: true, isPostable: true, code: true },
      });
      if (!account || !account.isActive || !account.isPostable) {
        throw new ActionError("Akun tidak ditemukan atau tidak dapat diposting.", "NOT_FOUND");
      }
      if (account.type !== expectedType) {
        throw new ActionError(
          `Akun ${account.code} bertipe ${account.type}; pemetaan ini memerlukan akun bertipe ${expectedType}.`,
          "VALIDATION",
        );
      }
      // isPostable is intended to mean "leaf posting account", but that
      // invariant is app-enforced only — verify leaf status explicitly so a
      // group account can never receive tax postings through this mapping.
      const child = await tx.account.findFirst({
        where: { companyId: user.companyId, parentId: account.id },
        select: { id: true },
      });
      if (child) {
        throw new ActionError(
          `Akun ${account.code} memiliki akun anak dan tidak dapat dipakai untuk pemetaan pajak.`,
          "VALIDATION",
        );
      }

      await tx.taxAccountMapping.upsert({
        where: {
          companyId_purpose: { companyId: user.companyId, purpose: parsed.purpose },
        },
        create: {
          companyId: user.companyId,
          purpose: parsed.purpose,
          accountId: parsed.accountId,
        },
        update: { accountId: parsed.accountId },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "TaxAccountMapping",
        entityId: parsed.purpose,
        description: `Pemetaan akun pajak ${parsed.purpose} diperbarui.`,
        after: { purpose: parsed.purpose, accountId: parsed.accountId },
      });
    });

    revalidatePath("/settings/tax");
    revalidatePath("/tax");
    return { ok: true, message: "Pemetaan akun pajak disimpan." };
  } catch (error) {
    return handleActionError(error);
  }
}

// ---------------------------------------------------------------------------
// Product tax classification
// ---------------------------------------------------------------------------

const productTaxSchema = z.object({
  productId: uuid,
  taxCategory: z.enum(["STANDARD", "LUXURY", "EXEMPT", "NON_TAXABLE"]),
  priceIncludesVat: z.boolean(),
});

export async function setProductTaxAction(
  _prev: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof productTaxSchema>;
  try {
    parsed = productTaxSchema.parse({
      productId: formData.get("productId"),
      taxCategory: formData.get("taxCategory"),
      priceIncludesVat:
        formData.get("priceIncludesVat") === "on" ||
        formData.get("priceIncludesVat") === "true",
    });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError();
    throw error;
  }

  try {
    const user = await requireActionUser("tax.configure");
    await prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { companyId: user.companyId, id: parsed.productId },
        select: { id: true, name: true, taxCategory: true, priceIncludesVat: true },
      });
      if (!product) throw new ActionError("Produk tidak ditemukan.", "NOT_FOUND");

      await tx.product.update({
        where: { id: product.id },
        data: {
          taxCategory: parsed.taxCategory,
          priceIncludesVat: parsed.priceIncludesVat,
        },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "UPDATE",
        entityType: "Product",
        entityId: product.id,
        description: `Klasifikasi PPN produk ${product.name} diubah.`,
        before: {
          taxCategory: product.taxCategory,
          priceIncludesVat: product.priceIncludesVat,
        },
        after: {
          taxCategory: parsed.taxCategory,
          priceIncludesVat: parsed.priceIncludesVat,
        },
      });
    });
    revalidatePath("/tax");
    revalidatePath("/inventory");
    return { ok: true, message: "Klasifikasi pajak produk disimpan." };
  } catch (error) {
    return handleActionError(error);
  }
}

// ---------------------------------------------------------------------------
// PPh Final UMKM monthly assessment
// ---------------------------------------------------------------------------

/**
 * Assesses PPh Final for a period: turnover = net sales revenue (sale total
 * minus output VAT) of COMPLETED, non-voided sales in the period. Eligibility
 * follows the OWNER-confirmed company tax profile (PP 55/2022 jo. PP 20/2026).
 * Creates a POSTED TaxAssessment + balanced journal atomically; a second
 * POSTED assessment for the same period is impossible (unique index).
 */
export async function postPphFinalAssessmentAction(
  _prev: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let period: string;
  let eligibilityConfirmed: boolean;
  let eligibilityNote: string;
  try {
    period = periodSchema.parse(formData.get("period"));
    eligibilityConfirmed =
      formData.get("eligibilityConfirmed") === "on" ||
      formData.get("eligibilityConfirmed") === "true";
    eligibilityNote = z.string().trim().max(500).parse(formData.get("eligibilityNote") ?? "");
  } catch {
    return validationError();
  }

  try {
    const user = await requireActionUser("tax.manage");
    const start = periodStart(period);
    const end = periodEnd(period);
    const yearStart = new Date(Date.UTC(Number(period.slice(0, 4)), 0, 1));

    const result = await prisma.$transaction(async (tx) => {
      const profile = await tx.companyTaxProfile.findUnique({
        where: { companyId: user.companyId },
      });
      if (!profile || !profile.isActive) {
        throw new ActionError(
          "Profil pajak perusahaan belum diatur. Lengkapi dulu di Pengaturan > Pajak.",
          "BUSINESS",
        );
      }
      if (profile.pphFinalRegime !== "FINAL_UMKM" || !profile.pphFinalEntityType) {
        throw new ActionError(
          "Perusahaan tidak terdaftar pada skema PPh Final UMKM.",
          "BUSINESS",
        );
      }

      const dup = await tx.taxAssessment.findFirst({
        where: {
          companyId: user.companyId,
          taxType: "PPH_FINAL",
          period,
          status: "POSTED",
        },
        select: { id: true },
      });
      if (dup) {
        throw new ActionError(
          `Penetapan PPh Final untuk periode ${period} sudah diposting.`,
          "CONFLICT",
        );
      }

      const rules = await getTaxRules(tx);
      const salesAgg = await tx.sale.aggregate({
        where: {
          companyId: user.companyId,
          status: "COMPLETED",
          soldAt: { gte: start, lte: end },
        },
        _sum: { totalAmount: true, outputVatTotal: true },
      });
      const monthlyTurnover = D(salesAgg._sum.totalAmount ?? 0).sub(
        D(salesAgg._sum.outputVatTotal ?? 0),
      );

      const ytdAgg = await tx.sale.aggregate({
        where: {
          companyId: user.companyId,
          status: "COMPLETED",
          soldAt: { gte: yearStart, lte: end },
        },
        _sum: { totalAmount: true, outputVatTotal: true },
      });
      const companyYtd = D(ytdAgg._sum.totalAmount ?? 0).sub(
        D(ytdAgg._sum.outputVatTotal ?? 0),
      );

      const calc = calculatePphFinal({
        entityType: profile.pphFinalEntityType,
        registrationDate: profile.pphFinalRegistrationDate,
        period,
        monthlyTurnover,
        companyTurnoverYtd: companyYtd,
        externalTurnoverYtd: profile.pphFinalExternalTurnoverYtd ?? 0,
        spouseTurnoverYtd: profile.pphFinalSpouseTurnoverYtd ?? 0,
        externalConfirmed: profile.pphFinalExternalTurnoverConfirmed,
        rules,
        on: end,
      });

      // PP 20/2026 exceptions and unverifiable inputs require an explicit
      // OWNER confirmation — never auto-post 0.5% on incomplete data.
      if (calc.requiresConfirmation) {
        if (!eligibilityConfirmed) {
          throw new ActionError(
            `Kelayakan PPh Final memerlukan konfirmasi OWNER: ${calc.flags.join(" ")}`,
            "BUSINESS",
          );
        }
        if (!eligibilityNote) {
          throw new ActionError(
            "Catatan konfirmasi kelayakan wajib diisi saat penetapan memerlukan review.",
            "VALIDATION",
          );
        }
      }

      const assessment = await tx.taxAssessment.create({
        data: {
          companyId: user.companyId,
          taxType: "PPH_FINAL",
          period,
          status: "POSTED",
          taxableBase: calc.monthlyTurnover,
          taxAmount: calc.taxAmount,
          details: {
            entityType: profile.pphFinalEntityType,
            monthlyTurnover: Number(calc.monthlyTurnover),
            annualTurnoverYtd: Number(calc.annualTurnoverYtd),
            exemptionApplied: calc.exemptionApplied,
            eligible: calc.eligible,
            reasons: calc.reasons,
            flags: calc.flags,
            externalTurnoverYtd: Number(profile.pphFinalExternalTurnoverYtd ?? 0),
            spouseTurnoverYtd: Number(profile.pphFinalSpouseTurnoverYtd ?? 0),
            requiresConfirmation: calc.requiresConfirmation,
            eligibilityConfirmed: eligibilityConfirmed || undefined,
            eligibilityNote: eligibilityNote || undefined,
          },
          ruleVersion: calc.ruleVersion,
          assessedById: user.id,
          assessedAt: new Date(),
        },
      });

      let journalEntryId: string | null = null;
      if (calc.taxAmount.gt(0)) {
        const expenseAccount = await requireTaxAccount(tx, user.companyId, "PPH_FINAL_EXPENSE");
        const payableAccount = await requireTaxAccount(tx, user.companyId, "PPH_FINAL_PAYABLE");
        const journal = await postJournal(tx, {
          companyId: user.companyId,
          sourceType: "TAX_ASSESSMENT",
          sourceId: assessment.id,
          description: `Penetapan PPh Final UMKM periode ${period}`,
          memo: `Omzet Rp ${calc.monthlyTurnover.toString()} × 0,5%`,
          lines: [
            { accountId: expenseAccount, debit: calc.taxAmount },
            { accountId: payableAccount, credit: calc.taxAmount },
          ],
          createdById: user.id,
          entryDate: end,
        });
        journalEntryId = journal.id;
        await tx.taxAssessment.update({
          where: { id: assessment.id },
          data: { journalEntryId },
        });
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "POST",
        entityType: "TaxAssessment",
        entityId: assessment.id,
        description: `Penetapan PPh Final ${period}: omzet Rp ${calc.monthlyTurnover.toString()}, PPh Rp ${calc.taxAmount.toString()}.`,
        after: {
          taxType: "PPH_FINAL",
          period,
          taxableBase: Number(calc.monthlyTurnover),
          taxAmount: Number(calc.taxAmount),
          eligible: calc.eligible,
          flags: calc.flags,
          eligibilityConfirmed: eligibilityConfirmed || undefined,
          eligibilityNote: eligibilityNote || undefined,
        },
      });

      return { id: assessment.id, taxAmount: calc.taxAmount, flags: calc.flags, eligible: calc.eligible };
    });

    revalidatePath("/tax");
    revalidatePath("/tax/pph-final");
    return {
      ok: true,
      message: `Penetapan PPh Final ${period} diposting.`,
      data: result,
    } as ActionResult & { data?: unknown };
  } catch (error) {
    return handleActionError(error);
  }
}

// ---------------------------------------------------------------------------
// PPN monthly assessment
// ---------------------------------------------------------------------------

/**
 * Assesses PPN for a period (Masa Pajak):
 * - Output VAT = Σ outputVatTotal of ALL sales dated in the period
 *   (COMPLETED and VOIDED — the invoice was issued) minus output VAT of
 *   sales VOIDED in the period (credit-note style reversal at void date).
 *   A sale voided in the same period it was sold nets to zero; a sale voided
 *   in a later period reverses in that later period.
 * - Recoverable input VAT = Σ inputVatAmount of receipts flagged
 *   vatRecoverable, period-assigned by taxInvoiceDate (tax point) falling
 *   back to receivedAt.
 * - Input VAT carry-forward chains through the latest prior POSTED PPN
 *   assessment's closing carry-forward.
 * - Netting journal (only when input VAT offsets output): Dr OUTPUT_VAT /
 *   Cr INPUT_VAT for the applied amount. Per-transaction journals already
 *   carry gross output VAT and input VAT debits, so the assessment only
 *   consumes input VAT against the output liability — never re-debits.
 */
export async function postPpnAssessmentAction(
  _prev: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let period: string;
  try {
    period = periodSchema.parse(formData.get("period"));
  } catch {
    return validationError();
  }

  try {
    const user = await requireActionUser("tax.manage");
    const start = periodStart(period);
    const end = periodEnd(period);

    await prisma.$transaction(async (tx) => {
      const dup = await tx.taxAssessment.findFirst({
        where: {
          companyId: user.companyId,
          taxType: "PPN",
          period,
          status: "POSTED",
        },
        select: { id: true },
      });
      if (dup) {
        throw new ActionError(`Penetapan PPN untuk periode ${period} sudah diposting.`, "CONFLICT");
      }

      const [soldAgg, voidedAgg, inputAgg, prior] = await Promise.all([
        tx.sale.aggregate({
          where: { companyId: user.companyId, soldAt: { gte: start, lte: end } },
          _sum: { outputVatTotal: true },
        }),
        tx.sale.aggregate({
          where: {
            companyId: user.companyId,
            status: "VOIDED",
            voidedAt: { gte: start, lte: end },
          },
          _sum: { outputVatTotal: true },
        }),
        tx.purchaseReceipt.aggregate({
          where: {
            companyId: user.companyId,
            vatRecoverable: true,
            inputVatAmount: { gt: 0 },
            OR: [
              { taxInvoiceDate: { gte: start, lte: end } },
              { taxInvoiceDate: null, receivedAt: { gte: start, lte: end } },
            ],
          },
          _sum: { inputVatAmount: true },
        }),
        tx.taxAssessment.findFirst({
          where: {
            companyId: user.companyId,
            taxType: "PPN",
            status: "POSTED",
            period: { lt: period },
          },
          orderBy: { period: "desc" },
          select: { details: true },
        }),
      ]);

      const outputVat = D(soldAgg._sum.outputVatTotal ?? 0).sub(
        D(voidedAgg._sum.outputVatTotal ?? 0),
      );
      const recoverableInput = D(inputAgg._sum.inputVatAmount ?? 0);
      const priorDetails = (prior?.details ?? {}) as Record<string, unknown>;
      const openingCarryForward = D(
        (priorDetails.closingCarryForward as Prisma.Decimal | number | string | undefined) ?? 0,
      );

      const calc = calculatePpnPeriod({
        outputVat,
        recoverableInputVat: recoverableInput,
        openingCarryForward,
      });

      const rules = await getTaxRules(tx);
      const ruleVersion =
        resolveRule(rules, "PPN", "STANDARD", end)?.version ?? null;

      const assessment = await tx.taxAssessment.create({
        data: {
          companyId: user.companyId,
          taxType: "PPN",
          period,
          status: "POSTED",
          taxableBase: calc.outputVat,
          taxAmount: calc.netPayable,
          details: {
            outputVat: Number(calc.outputVat),
            recoverableInputVat: Number(calc.recoverableInputVat),
            openingCarryForward: Number(calc.openingCarryForward),
            applied: Number(calc.applied),
            closingCarryForward: Number(calc.closingCarryForward),
            netPayable: Number(calc.netPayable),
            saleVoidReversals: Number(D(voidedAgg._sum.outputVatTotal ?? 0)),
            ruleVersion,
          },
          ruleVersion,
          assessedById: user.id,
          assessedAt: new Date(),
        },
      });

      let journalEntryId: string | null = null;
      if (calc.applied.gt(0)) {
        const outputVatAccount = await requireTaxAccount(tx, user.companyId, "OUTPUT_VAT");
        const inputVatAccount = await requireTaxAccount(tx, user.companyId, "INPUT_VAT");
        const journal = await postJournal(tx, {
          companyId: user.companyId,
          sourceType: "TAX_ASSESSMENT",
          sourceId: assessment.id,
          description: `Penetapan PPN periode ${period} — set-off PPN Masukan`,
          memo: `PPN Keluaran Rp ${calc.outputVat.toString()} di-offset PPN Masukan Rp ${calc.applied.toString()}`,
          lines: [
            { accountId: outputVatAccount, debit: calc.applied },
            { accountId: inputVatAccount, credit: calc.applied },
          ],
          createdById: user.id,
          entryDate: end,
        });
        journalEntryId = journal.id;
        await tx.taxAssessment.update({
          where: { id: assessment.id },
          data: { journalEntryId },
        });
      }

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "POST",
        entityType: "TaxAssessment",
        entityId: assessment.id,
        description: `Penetapan PPN ${period}: keluaran Rp ${calc.outputVat.toString()}, masukan Rp ${calc.recoverableInputVat.toString()}, terutang Rp ${calc.netPayable.toString()}.`,
        after: {
          taxType: "PPN",
          period,
          outputVat: Number(calc.outputVat),
          recoverableInputVat: Number(calc.recoverableInputVat),
          openingCarryForward: Number(calc.openingCarryForward),
          applied: Number(calc.applied),
          closingCarryForward: Number(calc.closingCarryForward),
          netPayable: Number(calc.netPayable),
        },
      });

      return { id: assessment.id, netPayable: calc.netPayable };
    });

    revalidatePath("/tax");
    revalidatePath("/tax/ppn");
    return { ok: true, message: `Penetapan PPN ${period} diposting.` };
  } catch (error) {
    return handleActionError(error);
  }
}

/** Voids a POSTED assessment and reverses its journal (if any). */
export async function voidTaxAssessmentAction(
  _prev: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let assessmentId: string;
  let reason: string;
  try {
    assessmentId = uuid.parse(formData.get("assessmentId"));
    reason = z.string().trim().min(3).max(500).parse(formData.get("reason"));
  } catch {
    return validationError();
  }

  try {
    const user = await requireActionUser("tax.manage");
    await prisma.$transaction(async (tx) => {
      const assessment = await tx.taxAssessment.findFirst({
        where: { id: assessmentId, companyId: user.companyId, status: "POSTED" },
      });
      if (!assessment) throw new ActionError("Penetapan tidak ditemukan atau sudah dibatalkan.", "NOT_FOUND");

      // Refuse void when settlements exist against this type+period — the
      // paid liability must be reversed first, never silently restored.
      const settlements = await tx.taxSettlement.count({
        where: { companyId: user.companyId, taxType: assessment.taxType, period: assessment.period },
      });
      if (settlements > 0) {
        throw new ActionError(
          "Penetapan tidak dapat dibatalkan karena sudah ada pelunasan untuk periode ini. Batalkan pelunasan terlebih dahulu.",
          "CONFLICT",
        );
      }

      // Reverse the original journal atomically with the status change.
      // PPN assessments legitimately have no journal when no input VAT was
      // applied (details.applied === 0); every other nonzero assessment and
      // any PPN assessment with an applied offset must have one.
      const details = (assessment.details ?? {}) as Record<string, unknown>;
      const ppnApplied =
        assessment.taxType === "PPN" ? D(Number(details.applied ?? 0)) : D(0);
      const journalExpected =
        assessment.journalEntryId !== null ||
        (assessment.taxAmount.gt(0) && assessment.taxType !== "PPN") ||
        ppnApplied.gt(0);
      if (assessment.journalEntryId) {
        await reverseJournal(tx, {
          companyId: user.companyId,
          sourceType: "TAX_ASSESSMENT_VOID",
          sourceId: assessment.id,
          reversesEntryId: assessment.journalEntryId,
          description: `Pembatalan penetapan ${assessment.taxType} ${assessment.period}`,
          memo: reason,
          createdById: user.id,
        });
      } else if (journalExpected) {
        throw new ActionError(
          "Integritas data: penetapan memiliki kewajiban pajak tetapi jurnal asal tidak ditemukan.",
          "BUSINESS",
        );
      }

      await tx.taxAssessment.update({
        where: { id: assessment.id },
        data: {
          status: "VOIDED",
          voidedAt: new Date(),
          voidedById: user.id,
          voidReason: reason,
        },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "VOID",
        entityType: "TaxAssessment",
        entityId: assessment.id,
        description: `Penetapan ${assessment.taxType} ${assessment.period} dibatalkan: ${reason}`,
        before: { taxType: assessment.taxType, period: assessment.period, taxAmount: Number(assessment.taxAmount) },
      });
    });
    revalidatePath("/tax");
    return { ok: true, message: "Penetapan dibatalkan." };
  } catch (error) {
    return handleActionError(error);
  }
}

// ---------------------------------------------------------------------------
// Tax settlements
// ---------------------------------------------------------------------------

const settlementSchema = z.object({
  taxType: z.enum(["PPN", "PPH_FINAL", "PPH21", "PPH23"]),
  period: periodSchema,
  amount: z.coerce.number().positive(),
  paidAt: z.string().min(8),
  billingCode: z.string().max(60).optional().or(z.literal("")),
  evidenceRef: z.string().max(200).optional().or(z.literal("")),
  cashAccountId: uuid,
  // Stable idempotency key generated by the client form — reused across
  // network retries so a repeated submission never double-posts.
  clientRequestId: uuid,
});

const PAYABLE_PURPOSE: Record<string, "PPH_FINAL_PAYABLE" | "PPH21_PAYABLE" | "PPH23_PAYABLE" | null> = {
  PPH_FINAL: "PPH_FINAL_PAYABLE",
  PPH21: "PPH21_PAYABLE",
  PPH23: "PPH23_PAYABLE",
  PPN: null, // PPN payable is OUTPUT_VAT net of INPUT_VAT — handled separately
};

/**
 * Material request-payload comparison for settlement idempotent replay.
 * Only fields the client actually submitted are compared — generated ids,
 * timestamps, and journal links naturally differ between retries. Amounts
 * use canonical Decimal equality so "1000" and "1000.00" are the same request.
 */
function settlementPayloadMatches(
  row: {
    taxType: string;
    period: string;
    amount: Prisma.Decimal;
    paidAt: Date;
    cashAccountId: string;
    billingCode: string | null;
    evidenceRef: string | null;
  },
  parsed: z.infer<typeof settlementSchema>,
): boolean {
  const paidDate = new Date(parsed.paidAt);
  const paidKey = Number.isNaN(paidDate.getTime())
    ? parsed.paidAt
    : paidDate.toISOString().slice(0, 10);
  return (
    row.taxType === parsed.taxType &&
    row.period === parsed.period &&
    D(row.amount).equals(new Prisma.Decimal(parsed.amount)) &&
    row.paidAt.toISOString().slice(0, 10) === paidKey &&
    row.cashAccountId === parsed.cashAccountId &&
    (row.billingCode ?? "") === (parsed.billingCode || "") &&
    (row.evidenceRef ?? "") === (parsed.evidenceRef || "")
  );
}

function settlementPayloadConflict(): ActionResult {
  return {
    ok: false,
    error: "ID permintaan ini sudah digunakan untuk pelunasan dengan data yang berbeda.",
    code: "CONFLICT",
  };
}

export async function postTaxSettlementAction(
  _prev: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof settlementSchema>;
  try {
    parsed = settlementSchema.parse({
      taxType: formData.get("taxType"),
      period: formData.get("period"),
      amount: formData.get("amount"),
      paidAt: formData.get("paidAt"),
      billingCode: formData.get("billingCode"),
      evidenceRef: formData.get("evidenceRef"),
      cashAccountId: formData.get("cashAccountId"),
      clientRequestId: formData.get("clientRequestId"),
    });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError();
    throw error;
  }

  let companyId: string | null = null;
  try {
    const user = await requireActionUser("tax.manage");
    companyId = user.companyId;
    const amount = new Prisma.Decimal(parsed.amount);

    const outcome = await prisma.$transaction(async (tx) => {
      // Serialize all settlements for this company+taxType+period. A second
      // concurrent request blocks here until the first commits, then sees
      // the freshly posted settlement in the outstanding recalculation.
      await tx.$queryRaw`
        SELECT pg_advisory_xact_lock(
          hashtextextended(${`tax-settlement:${user.companyId}:${parsed.taxType}:${parsed.period}`}, 0)
        )
      `;

      // Idempotent replay: same clientRequestId + identical payload returns
      // the existing settlement — no second journal, no second audit event.
      // Same key with a DIFFERENT payload is a conflict, never a replay.
      const existing = await tx.taxSettlement.findFirst({
        where: {
          companyId: user.companyId,
          clientRequestId: parsed.clientRequestId,
        },
      });
      if (existing) {
        if (!settlementPayloadMatches(existing, parsed)) {
          throw new ActionError(
            "ID permintaan ini sudah digunakan untuk pelunasan dengan data yang berbeda.",
            "CONFLICT",
          );
        }
        return { row: existing, deduplicated: true };
      }

      // Outstanding liability for taxType+period.
      const assessed = await tx.taxAssessment.aggregate({
        where: {
          companyId: user.companyId,
          taxType: parsed.taxType,
          period: parsed.period,
          status: "POSTED",
        },
        _sum: { taxAmount: true },
      });
      const settled = await tx.taxSettlement.aggregate({
        where: { companyId: user.companyId, taxType: parsed.taxType, period: parsed.period },
        _sum: { amount: true },
      });
      const outstanding = D(assessed._sum.taxAmount ?? 0).sub(D(settled._sum.amount ?? 0));
      if (amount.gt(outstanding)) {
        throw new ActionError(
          `Pelunasan melebihi sisa kewajiban (sisa Rp ${outstanding.toString()}).`,
          "VALIDATION",
        );
      }

      const cashAccount = await tx.account.findFirst({
        where: { companyId: user.companyId, id: parsed.cashAccountId },
        select: { id: true, type: true, isActive: true, isPostable: true },
      });
      if (!cashAccount || !cashAccount.isActive || !cashAccount.isPostable || cashAccount.type !== "ASSET") {
        throw new ActionError("Akun kas/bank tidak valid.", "VALIDATION");
      }

      const purpose = PAYABLE_PURPOSE[parsed.taxType];
      const payableAccountId = purpose
        ? await requireTaxAccount(tx, user.companyId, purpose)
        : await requireTaxAccount(tx, user.companyId, "OUTPUT_VAT");

      const journal = await postJournal(tx, {
        companyId: user.companyId,
        sourceType: "TAX_SETTLEMENT",
        sourceId: crypto.randomUUID(),
        description: `Pelunasan ${parsed.taxType} periode ${parsed.period}`,
        lines: [
          { accountId: payableAccountId, debit: amount },
          { accountId: cashAccount.id, credit: amount },
        ],
        createdById: user.id,
        entryDate: new Date(parsed.paidAt),
      });

      const row = await tx.taxSettlement.create({
        data: {
          companyId: user.companyId,
          taxType: parsed.taxType,
          period: parsed.period,
          amount,
          paidAt: new Date(parsed.paidAt),
          billingCode: parsed.billingCode || null,
          evidenceRef: parsed.evidenceRef || null,
          cashAccountId: parsed.cashAccountId,
          journalEntryId: journal.id,
          clientRequestId: parsed.clientRequestId,
          createdById: user.id,
        },
      });
      // Re-point journal source to the settlement id for traceability.
      await tx.journalEntry.update({
        where: { id: journal.id },
        data: { sourceId: row.id },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "CREATE",
        entityType: "TaxSettlement",
        entityId: row.id,
        description: `Pelunasan ${parsed.taxType} ${parsed.period} sebesar Rp ${amount.toString()}.`,
        after: {
          taxType: parsed.taxType,
          period: parsed.period,
          amount: Number(amount),
          billingCode: parsed.billingCode || null,
        },
      });
      return { row, deduplicated: false };
    });

    revalidatePath("/tax");
    return outcome.deduplicated
      ? { ok: true, message: "Pelunasan ini sudah tercatat sebelumnya." }
      : { ok: true, message: "Pelunasan pajak dicatat." };
  } catch (error) {
    // P2002 replay candidate — only when the violation targets the
    // (company_id, client_request_id) idempotency constraint. Prisma reports
    // the violated fields/constraint in error.meta.target; when metadata is
    // unavailable (e.g. driver-level errors), fall back to a safe re-query
    // that still requires an exact material-payload match before replaying.
    if (companyId && (error as { code?: unknown })?.code === "P2002") {
      const meta = (error as { meta?: { target?: unknown } }).meta?.target;
      const target = Array.isArray(meta) ? meta.join(",") : String(meta ?? "");
      const targetIsIdempotencyKey =
        meta === undefined ||
        target.includes("client_request_id") ||
        target.includes("clientRequestId") ||
        target.includes("tax_settlements_company_id_client_request_id");
      if (targetIsIdempotencyKey) {
        const existing = await prisma.taxSettlement.findFirst({
          where: {
            companyId,
            clientRequestId: parsed.clientRequestId,
          },
        });
        if (existing && settlementPayloadMatches(existing, parsed)) {
          revalidatePath("/tax");
          return { ok: true, message: "Pelunasan ini sudah tercatat sebelumnya." };
        }
        if (existing) return settlementPayloadConflict();
      }
    }
    return handleActionError(error);
  }
}

// ---------------------------------------------------------------------------
// Employee tax profiles (PPh 21)
// ---------------------------------------------------------------------------

const employeeSchema = z.object({
  employeeId: uuid.optional().or(z.literal("")),
  fullName: z.string().trim().min(2).max(200),
  npwp: z.string().max(60).optional().or(z.literal("")),
  identityNumber: z.string().max(60).optional().or(z.literal("")),
  ptkpStatus: z.enum(PTKP_STATUSES),
  recipientType: z.enum(RECIPIENT_TYPES),
  effectiveFrom: z.string().optional().or(z.literal("")),
  isActive: z.boolean(),
});

export async function saveEmployeeTaxProfileAction(
  _prev: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof employeeSchema>;
  try {
    const employeeIdRaw = formData.get("employeeId");
    parsed = employeeSchema.parse({
      employeeId: typeof employeeIdRaw === "string" && employeeIdRaw !== "" ? employeeIdRaw : "",
      fullName: formData.get("fullName"),
      npwp: formData.get("npwp"),
      identityNumber: formData.get("identityNumber"),
      ptkpStatus: formData.get("ptkpStatus"),
      recipientType: formData.get("recipientType"),
      effectiveFrom: formData.get("effectiveFrom"),
      isActive: formData.get("isActive") !== "false",
    });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError();
    throw error;
  }

  try {
    const user = await requireActionUser("tax.manage");
    const employeeId = parsed.employeeId || null;
    await prisma.$transaction(async (tx) => {
      const data = {
        fullName: parsed.fullName,
        npwp: parsed.npwp || null,
        identityNumber: parsed.identityNumber || null,
        ptkpStatus: parsed.ptkpStatus,
        recipientType: parsed.recipientType,
        isActive: parsed.isActive,
        effectiveFrom: parsed.effectiveFrom ? new Date(parsed.effectiveFrom) : null,
      };
      if (employeeId) {
        const existing = await tx.employeeTaxProfile.findFirst({
          where: { id: employeeId, companyId: user.companyId },
          select: { id: true },
        });
        if (!existing) throw new ActionError("Karyawan tidak ditemukan.", "NOT_FOUND");
        await tx.employeeTaxProfile.update({ where: { id: existing.id }, data });
      } else {
        await tx.employeeTaxProfile.create({
          data: { companyId: user.companyId, createdById: user.id, ...data },
        });
      }
      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: employeeId ? "UPDATE" : "CREATE",
        entityType: "EmployeeTaxProfile",
        entityId: employeeId,
        description: `Profil pajak karyawan ${parsed.fullName} disimpan.`,
        after: {
          fullName: parsed.fullName,
          ptkpStatus: parsed.ptkpStatus,
          recipientType: parsed.recipientType,
          isActive: parsed.isActive,
        },
      });
    });
    revalidatePath("/tax/payroll");
    return { ok: true, message: "Profil karyawan disimpan." };
  } catch (error) {
    return handleActionError(error);
  }
}

// ---------------------------------------------------------------------------
// Payroll run (PPh 21)
// ---------------------------------------------------------------------------

const payrollLineSchema = z.object({
  employeeId: uuid,
  grossAmount: z.coerce.number().min(0),
  // Employee-reported iuran pensiun (legally deductible only for employees,
  // only used in the annual Pasal 17 reconciliation — TER ignores it).
  pensionContribution: z.coerce.number().min(0).optional(),
  // Optional manual TER harian per-day gross for NON_PERMANENT daily-paid
  // recipients; when present it overrides the monthly TER path.
  dailyGross: z.coerce.number().min(0).optional(),
});

const payrollSchema = z.object({
  period: periodSchema,
  method: z.enum(["TER_MONTHLY", "TER_DAILY", "ANNUAL_RECONCILE"]).default("TER_MONTHLY"),
  notes: z.string().max(2000).optional().or(z.literal("")),
  lines: z.array(payrollLineSchema).min(1).max(500),
});

function parsePayrollJson(raw: unknown): unknown {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Posts a payroll run: computes PPh 21 per line (TER bulanan for Jan–Nov,
 * Pasal 17 annual reconciliation for December, TER harian for daily-paid
 * non-permanent recipients), then posts Dr Salary Expense / Cr PPh 21 Payable
 * / Cr Net Salary Payable. Posted runs are immutable.
 */
export async function postPayrollRunAction(
  _prev: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let parsed: z.infer<typeof payrollSchema>;
  try {
    const raw = parsePayrollJson(formData.get("lines"));
    if (raw === null) return validationError();
    parsed = payrollSchema.parse({
      period: formData.get("period"),
      method: formData.get("method") || "TER_MONTHLY",
      notes: formData.get("notes"),
      lines: raw,
    });
  } catch (error) {
    if (error instanceof z.ZodError) return validationError();
    throw error;
  }

  const month = Number(parsed.period.slice(5, 7));
  // December (or explicit ANNUAL_RECONCILE) uses the annual method.
  const effectiveMethod =
    parsed.method === "ANNUAL_RECONCILE" || month === 12
      ? "ANNUAL_RECONCILE"
      : parsed.method;

  try {
    const user = await requireActionUser("tax.manage");
    await prisma.$transaction(async (tx) => {
      const dup = await tx.payrollRun.findFirst({
        where: {
          companyId: user.companyId,
          period: parsed.period,
          status: "POSTED",
        },
        select: { id: true },
      });
      if (dup) {
        throw new ActionError(`Payroll periode ${parsed.period} sudah diposting.`, "CONFLICT");
      }

      const employeeIds = [...new Set(parsed.lines.map((l) => l.employeeId))];
      const employees = await tx.employeeTaxProfile.findMany({
        where: { companyId: user.companyId, id: { in: employeeIds }, isActive: true },
        select: {
          id: true, fullName: true, ptkpStatus: true, recipientType: true,
          effectiveFrom: true, effectiveTo: true,
        },
      });
      const empMap = new Map(employees.map((e) => [e.id, e]));
      for (const line of parsed.lines) {
        if (!empMap.has(line.employeeId)) {
          throw new ActionError("Ada karyawan yang tidak aktif atau bukan milik perusahaan.", "VALIDATION");
        }
        const emp = empMap.get(line.employeeId)!;
        // The tax profile must be effective for this period — a profile
        // edited later never rewrites history, and an expired/future profile
        // cannot be used for this period.
        const pEnd = periodEnd(parsed.period);
        const pStart = periodStart(parsed.period);
        if (emp.effectiveFrom && emp.effectiveFrom > pEnd) {
          throw new ActionError(`Profil pajak ${emp.fullName} belum berlaku pada periode ${parsed.period}.`, "VALIDATION");
        }
        if (emp.effectiveTo && emp.effectiveTo < pStart) {
          throw new ActionError(`Profil pajak ${emp.fullName} sudah tidak berlaku pada periode ${parsed.period}.`, "VALIDATION");
        }
        if ((line.pensionContribution ?? 0) > 0 && emp.recipientType === "NON_EMPLOYEE") {
          throw new ActionError(
            `Iuran pensiun hanya dapat dikurangkan untuk karyawan, bukan penerima NON_EMPLOYEE (${emp.fullName}).`,
            "VALIDATION",
          );
        }
      }

      const rules = await getTaxRules(tx);
      const on = periodEnd(parsed.period);
      const yearPrefix = parsed.period.slice(0, 4);

      const computed = [];
      let totalGross = D(0);
      let totalTax = D(0);
      let totalNet = D(0);

      for (const line of parsed.lines) {
        const emp = empMap.get(line.employeeId)!;
        const gross = D(line.grossAmount);
        const pension = D(line.pensionContribution ?? 0);
        let tax = D(0);
        let method = effectiveMethod;
        let terCategory: string | null = null;
        let ruleVersion: string | null = null;
        let taxableIncome = gross;
        const details: Record<string, unknown> = { pensionContribution: Number(pension) };

        if (line.dailyGross !== undefined && emp.recipientType === "NON_PERMANENT") {
          const daily = calculateTerHarian(line.dailyGross);
          method = "TER_DAILY";
          tax = daily.tax;
          details.dailyMethod = daily.method;
          if (daily.method === "MANUAL_REVIEW") {
            throw new ActionError(
              `Penghasilan harian ${emp.fullName} melebihi Rp2,5 juta — PERLU review manual (Pasal 17 × 50%).`,
              "VALIDATION",
            );
          }
        } else if (effectiveMethod === "ANNUAL_RECONCILE") {
          // Annual gross = YTD gross from prior posted payroll lines + this run.
          const priorRuns = await tx.payrollLine.findMany({
            where: {
              companyId: user.companyId,
              employeeId: emp.id,
              payrollRun: { period: { startsWith: yearPrefix }, status: "POSTED" },
            },
            select: { grossAmount: true, pph21Amount: true },
          });
          const annualGross = priorRuns.reduce((s, r) => s.add(r.grossAmount), gross);
          const withheld = priorRuns.reduce((s, r) => s.add(r.pph21Amount), D(0));
          const annual = calculatePph21Annual({
            annualGross,
            ptkp: emp.ptkpStatus,
            pensionContribution: pension,
            rules,
            on,
          });
          tax = annual.tax.sub(withheld).greaterThan(D(0))
            ? annual.tax.sub(withheld)
            : D(0);
          ruleVersion = annual.ruleVersion;
          taxableIncome = annual.taxableIncome;
          details.annualTax = Number(annual.tax);
          details.withheldYtd = Number(withheld);
          terCategory = terCategoryForPtkp(emp.ptkpStatus);
        } else {
          const ter = calculateTerMonthly({ gross, ptkp: emp.ptkpStatus, rules, on });
          tax = ter.tax;
          terCategory = ter.terCategory;
          ruleVersion = ter.ruleVersion;
        }

        const net = round2(gross.sub(tax));
        totalGross = totalGross.add(gross);
        totalTax = totalTax.add(tax);
        totalNet = totalNet.add(net);
        computed.push({
          employeeId: emp.id,
          employeeName: emp.fullName,
          gross,
          tax,
          net,
          taxableIncome,
          pension,
          ptkpStatus: emp.ptkpStatus,
          terCategory,
          method,
          ruleVersion,
          details,
        });
      }

      const run = await tx.payrollRun.create({
        data: {
          companyId: user.companyId,
          period: parsed.period,
          status: "POSTED",
          totalGross,
          totalTax,
          totalNet,
          method: effectiveMethod,
          notes: parsed.notes || null,
          postedById: user.id,
          postedAt: new Date(),
          createdById: user.id,
        },
        select: { id: true },
      });
      await tx.payrollLine.createMany({
        data: computed.map((c) => ({
          companyId: user.companyId,
          payrollRunId: run.id,
          employeeId: c.employeeId,
          employeeName: c.employeeName,
          grossAmount: c.gross,
          taxableIncome: c.taxableIncome,
          pph21Amount: c.tax,
          netAmount: c.net,
          ptkpStatus: c.ptkpStatus,
          pensionContribution: c.pension,
          terCategory: c.terCategory,
          calculationMethod: c.method,
          ruleVersion: c.ruleVersion,
          details: c.details as Prisma.InputJsonValue,
        })),
      });

      const expenseAccount = await requireTaxAccount(tx, user.companyId, "PPH21_EXPENSE");
      const payableAccount = await requireTaxAccount(tx, user.companyId, "PPH21_PAYABLE");
      const netPayableAccount = await requireTaxAccount(tx, user.companyId, "PPH21_NET_PAYABLE");

      const journal = await postJournal(tx, {
        companyId: user.companyId,
        sourceType: "PAYROLL",
        sourceId: run.id,
        description: `Payroll ${parsed.period} — PPh 21`,
        memo: parsed.notes || undefined,
        lines: [
          { accountId: expenseAccount, debit: round2(totalGross) },
          ...(totalTax.gt(0)
            ? [{ accountId: payableAccount, credit: round2(totalTax) }]
            : []),
          { accountId: netPayableAccount, credit: round2(totalNet) },
        ],
        createdById: user.id,
        entryDate: periodEnd(parsed.period),
      });
      await tx.payrollRun.update({
        where: { id: run.id },
        data: { journalEntryId: journal.id },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "POST",
        entityType: "PayrollRun",
        entityId: run.id,
        description: `Payroll ${parsed.period} diposting: bruto Rp ${totalGross.toString()}, PPh 21 Rp ${totalTax.toString()}.`,
        after: {
          period: parsed.period,
          method: effectiveMethod,
          totalGross: Number(totalGross),
          totalTax: Number(totalTax),
          totalNet: Number(totalNet),
          lineCount: computed.length,
        },
      });

      return { id: run.id, totalGross, totalTax, totalNet };
    });

    revalidatePath("/tax/payroll");
    revalidatePath("/tax");
    return { ok: true, message: `Payroll ${parsed.period} diposting.` };
  } catch (error) {
    return handleActionError(error);
  }
}

/** Voids a posted payroll run and reverses its journal. */
export async function voidPayrollRunAction(
  _prev: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  let runId: string;
  let reason: string;
  try {
    runId = uuid.parse(formData.get("runId"));
    reason = z.string().trim().min(3).max(500).parse(formData.get("reason"));
  } catch {
    return validationError();
  }

  try {
    const user = await requireActionUser("tax.manage");
    await prisma.$transaction(async (tx) => {
      const run = await tx.payrollRun.findFirst({
        where: { id: runId, companyId: user.companyId, status: "POSTED" },
        select: { id: true, period: true, journalEntryId: true, totalGross: true, totalTax: true },
      });
      if (!run) throw new ActionError("Payroll tidak ditemukan atau sudah dibatalkan.", "NOT_FOUND");

      // A posted payroll always has a journal; refuse to orphan it, and
      // refuse to restore a PPh 21 liability that was already settled.
      if (!run.journalEntryId) {
        throw new ActionError(
          "Integritas data: payroll tidak memiliki jurnal asal.",
          "BUSINESS",
        );
      }
      const settlements = await tx.taxSettlement.count({
        where: { companyId: user.companyId, taxType: "PPH21", period: run.period },
      });
      if (settlements > 0) {
        throw new ActionError(
          `Payroll ${run.period} tidak dapat dibatalkan karena PPh 21 periode ini sudah dilunasi. Batalkan pelunasan terlebih dahulu.`,
          "CONFLICT",
        );
      }

      await reverseJournal(tx, {
        companyId: user.companyId,
        sourceType: "PAYROLL_VOID",
        sourceId: run.id,
        reversesEntryId: run.journalEntryId,
        description: `Pembatalan payroll ${run.period}`,
        memo: reason,
        createdById: user.id,
      });

      await tx.payrollRun.update({
        where: { id: run.id },
        data: {
          status: "VOIDED",
          voidedAt: new Date(),
          voidedById: user.id,
          voidReason: reason,
        },
      });

      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "VOID",
        entityType: "PayrollRun",
        entityId: run.id,
        description: `Payroll ${run.period} dibatalkan: ${reason}`,
        before: { period: run.period, totalGross: Number(run.totalGross), totalTax: Number(run.totalTax) },
      });
    });
    revalidatePath("/tax/payroll");
    return { ok: true, message: "Payroll dibatalkan." };
  } catch (error) {
    return handleActionError(error);
  }
}
