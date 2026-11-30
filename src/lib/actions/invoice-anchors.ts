"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionUser } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import { ActionError, type ActionResult } from "@/lib/errors";
import { registerDocumentAnchor } from "@/lib/invoices/anchors";

const schema = z.object({
  saleId: z.string().uuid("Transaksi tidak valid."),
  version: z.coerce.number().int().min(1, "Versi tidak valid."),
});

/**
 * Registers the verified pdfSha256 of one invoice document version into the
 * NIAGARA off-chain registry. Idempotent — an identical retry returns the
 * existing record without new writes.
 */
export async function registerInvoiceAnchorAction(
  _previousState: ActionResult | undefined,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requireActionUser("sales.invoice");
    const parsed = schema.safeParse({
      saleId: formData.get("saleId"),
      version: formData.get("version"),
    });
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Data tidak valid.",
        code: "VALIDATION",
      };
    }

    const result = await registerDocumentAnchor(
      { ...user, viewAll: can(user.role, "sales.viewAll") },
      parsed.data.saleId,
      parsed.data.version,
    );
    if (!result.ok) {
      throw new ActionError(result.error, "CONFLICT");
    }

    revalidatePath(`/sales/${parsed.data.saleId}`);
    return {
      ok: true,
      message: result.created
        ? "Hash didaftarkan ke registry off-chain NIAGARA."
        : "Hash sudah terdaftar di registry off-chain NIAGARA.",
    };
  } catch (error) {
    if (error instanceof ActionError) {
      return { ok: false, error: error.message, code: error.code };
    }
    console.error("[invoice anchor action]", error);
    return {
      ok: false,
      error: "Pendaftaran hash gagal. Silakan coba lagi.",
      code: "BUSINESS",
    };
  }
}
