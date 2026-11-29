import { prisma } from "@/lib/prisma";
import type { InvoiceSaleSource } from "./snapshot";

/**
 * Fetches the authoritative invoice source data for a sale, scoped to the
 * caller's company and (for non-viewAll users) their own cashier sales.
 * Returns null when the sale is not visible — callers must map that to 404.
 */
export async function getInvoiceSaleSource(
  companyId: string,
  saleId: string,
  scope: { userId: string; viewAll: boolean },
): Promise<InvoiceSaleSource | null> {
  const sale = await prisma.sale.findFirst({
    where: {
      id: saleId,
      companyId,
      ...(scope.viewAll ? {} : { cashierId: scope.userId }),
    },
    select: {
      transactionNumber: true,
      soldAt: true,
      paymentMethod: true,
      status: true,
      totalAmount: true,
      outputVatTotal: true,
      voidedAt: true,
      voidReason: true,
      customerNameSnapshot: true,
      customerAddressSnapshot: true,
      customerNpwpSnapshot: true,
      company: {
        select: {
          name: true,
          address: true,
          phone: true,
          contactEmail: true,
          companyTaxProfile: { select: { npwp: true } },
        },
      },
      items: {
        orderBy: { createdAt: "asc" },
        select: {
          productNameSnapshot: true,
          skuSnapshot: true,
          unitSnapshot: true,
          quantity: true,
          baseQuantity: true,
          conversionFactorSnapshot: true,
          sellingPriceSnapshot: true,
          subtotal: true,
          vatAmount: true,
          netAmount: true,
          vatRate: true,
          dppMethod: true,
        },
      },
    },
  });
  return sale;
}

export interface InvoiceVersionSummary {
  id: string;
  version: number;
  statusSnapshot: string;
  createdAt: Date;
  /** First 12 hex chars of the recorded PDF hash — safe to display. */
  pdfSha256Prefix: string;
}

/**
 * Lists all immutable document versions of a sale's invoice, newest first.
 * Company-scoped through the SaleInvoice row; returns [] when no invoice
 * exists. Callers must have already enforced sale visibility — this query
 * intentionally does not re-check cashier scoping.
 */
export async function listInvoiceVersions(
  companyId: string,
  saleId: string,
): Promise<InvoiceVersionSummary[]> {
  const invoice = await prisma.saleInvoice.findFirst({
    where: { companyId, saleId },
    select: { id: true },
  });
  if (!invoice) return [];

  const versions = await prisma.invoiceDocumentVersion.findMany({
    where: { invoiceId: invoice.id, companyId },
    select: {
      id: true,
      version: true,
      statusSnapshot: true,
      createdAt: true,
      pdfSha256: true,
    },
  });
  return versions
    .sort((a, b) => b.version - a.version)
    .map((v) => ({
      id: v.id,
      version: v.version,
      statusSnapshot: v.statusSnapshot,
      createdAt: v.createdAt,
      pdfSha256Prefix: v.pdfSha256.slice(0, 12),
    }));
}
