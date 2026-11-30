import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import { getInvoiceSaleSource } from "@/lib/invoices/queries";
import {
  getInvoiceDocument,
  getInvoiceVersionDocument,
} from "@/lib/invoices/service";
import {
  InvoiceStorageConfigError,
  InvoiceStorageError,
} from "@/lib/invoices/storage";

export const dynamic = "force-dynamic";

/**
 * GET /sales/[id]/invoice — authenticated commercial invoice PDF download.
 * GET /sales/[id]/invoice?v=N — downloads the exact immutable version N,
 * including superseded historical versions. Read-only against accounting
 * data; never regenerates from live sale records.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Unauthorized", { status: 401 });
  if (!can(user.role, "sales.invoice")) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const { id } = await params;
  const viewAll = can(user.role, "sales.viewAll");
  const sale = await getInvoiceSaleSource(user.companyId, id, {
    userId: user.id,
    viewAll,
  });
  // 404 (not 403) so cross-tenant and other-cashier sales are indistinguishable.
  if (!sale) return new NextResponse("Not found", { status: 404 });

  const versionParam = new URL(request.url).searchParams.get("v");
  const versionNumber = versionParam === null ? null : Number(versionParam);
  if (versionNumber !== null && (!Number.isInteger(versionNumber) || versionNumber < 1)) {
    return new NextResponse("Invalid version", { status: 400 });
  }

  try {
    const result =
      versionNumber === null
        ? await getInvoiceDocument({ ...user, viewAll }, id, sale)
        : await getInvoiceVersionDocument(user, id, versionNumber);
    if (!result.ok) {
      return new NextResponse(result.error, { status: result.status });
    }
    return new NextResponse(result.bytes as unknown as BodyInit, {
      headers: {
        "Content-Type": result.contentType,
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof InvoiceStorageConfigError) {
      return new NextResponse(error.message, { status: 503 });
    }
    if (error instanceof InvoiceStorageError) {
      return new NextResponse(error.message, { status: 502 });
    }
    throw error;
  }
}
