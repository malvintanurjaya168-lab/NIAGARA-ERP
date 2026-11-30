import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";

// ---------------------------------------------------------------------------
// Invoice document snapshot (Step 13.1)
//
// The snapshot contains ONLY fields that appear on the rendered invoice.
// Cost, margin, purchase-cost, internal notes, and stock data are excluded
// by construction. Decimals are serialized as strings so the canonical JSON
// (and therefore snapshotSha256) is stable across runtimes.
// ---------------------------------------------------------------------------

export const INVOICE_GENERATOR_VERSION = "invoice-pdf/1.2.0";

export interface InvoiceItemSnapshot {
  no: number;
  sku: string;
  name: string;
  unit: string;
  /** Quantity in the sold unit (entered unit). */
  quantity: string;
  /** Base-unit quantity actually deducted from stock. */
  baseQuantity: string;
  conversionFactor: string;
  unitPrice: string;
  subtotal: string;
  vatAmount: string | null;
  netAmount: string | null;
  vatRate: string | null;
  dppMethod: string | null;
}

export interface InvoiceSnapshot {
  generatorVersion: string;
  invoiceNumber: string;
  version: number;
  /** Issue timestamp rendered on the document (company timezone). */
  issuedAt: string;
  status: "COMPLETED" | "VOIDED";
  voidedAt: string | null;
  voidReason: string | null;
  company: {
    name: string;
    address: string | null;
    phone: string | null;
    email: string | null;
    npwp: string | null;
  };
  customer: {
    name: string;
    address: string | null;
    npwp: string | null;
  } | null;
  /** Original POS receipt number (TRX-...), shown as reference only. */
  transactionNumber: string;
  /** Original sale timestamp — the transaction's business date. */
  soldAt: string;
  paymentMethod: string;
  items: InvoiceItemSnapshot[];
  totals: {
    /** Sum of line subtotals (VAT-exclusive base where VAT applies). */
    subtotal: string;
    vatTotal: string;
    total: string;
  };
}

const dec = (value: Prisma.Decimal | number | string | null | undefined) =>
  value === null || value === undefined ? null : new Prisma.Decimal(value).toString();

export interface InvoiceSaleSource {
  transactionNumber: string;
  soldAt: Date;
  paymentMethod: string;
  status: "COMPLETED" | "VOIDED";
  totalAmount: Prisma.Decimal;
  outputVatTotal: Prisma.Decimal;
  voidedAt: Date | null;
  voidReason: string | null;
  customerNameSnapshot: string | null;
  customerAddressSnapshot: string | null;
  customerNpwpSnapshot: string | null;
  company: {
    name: string;
    address: string | null;
    phone: string | null;
    contactEmail: string | null;
    companyTaxProfile: { npwp: string | null } | null;
  };
  items: {
    productNameSnapshot: string;
    skuSnapshot: string;
    unitSnapshot: string;
    quantity: Prisma.Decimal;
    baseQuantity: Prisma.Decimal;
    conversionFactorSnapshot: Prisma.Decimal;
    sellingPriceSnapshot: Prisma.Decimal;
    subtotal: Prisma.Decimal;
    vatAmount: Prisma.Decimal | null;
    netAmount: Prisma.Decimal | null;
    vatRate: Prisma.Decimal | null;
    dppMethod: string | null;
  }[];
}

/**
 * Builds the canonical invoice snapshot from authoritative sale snapshots.
 * Never queries live product/partner prices — SaleItem snapshot columns are
 * the single source of truth.
 */
export function buildInvoiceSnapshot(params: {
  invoiceNumber: string;
  version: number;
  issuedAt: Date;
  sale: InvoiceSaleSource;
}): InvoiceSnapshot {
  const { sale } = params;
  const items: InvoiceItemSnapshot[] = sale.items.map((item, index) => ({
    no: index + 1,
    sku: item.skuSnapshot,
    name: item.productNameSnapshot,
    unit: item.unitSnapshot,
    quantity: dec(item.quantity)!,
    baseQuantity: dec(item.baseQuantity)!,
    conversionFactor: dec(item.conversionFactorSnapshot)!,
    unitPrice: dec(item.sellingPriceSnapshot)!,
    subtotal: dec(item.subtotal)!,
    vatAmount: dec(item.vatAmount),
    netAmount: dec(item.netAmount),
    vatRate: dec(item.vatRate),
    dppMethod: item.dppMethod,
  }));

  // subtotal shown on the document = VAT-exclusive merchandise value when VAT
  // applies (netAmount), otherwise the gross line subtotal. totalAmount and
  // outputVatTotal come straight from the stored sale row.
  const merchandiseSubtotal = sale.items.reduce(
    (sum, item) => sum.add(item.netAmount ?? item.subtotal),
    new Prisma.Decimal(0),
  );

  return {
    generatorVersion: INVOICE_GENERATOR_VERSION,
    invoiceNumber: params.invoiceNumber,
    version: params.version,
    issuedAt: params.issuedAt.toISOString(),
    status: sale.status,
    voidedAt: sale.voidedAt ? sale.voidedAt.toISOString() : null,
    voidReason: sale.voidReason,
    company: {
      name: sale.company.name,
      address: sale.company.address,
      phone: sale.company.phone,
      email: sale.company.contactEmail,
      npwp: sale.company.companyTaxProfile?.npwp ?? null,
    },
    customer: sale.customerNameSnapshot
      ? {
          name: sale.customerNameSnapshot,
          address: sale.customerAddressSnapshot,
          npwp: sale.customerNpwpSnapshot,
        }
      : null,
    transactionNumber: sale.transactionNumber,
    soldAt: sale.soldAt.toISOString(),
    paymentMethod: sale.paymentMethod,
    items,
    totals: {
      subtotal: merchandiseSubtotal.toString(),
      vatTotal: sale.outputVatTotal.toString(),
      total: sale.totalAmount.toString(),
    },
  };
}

/** Recursively sorts object keys so JSONB round-trips stay canonical. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, sortKeys((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

/**
 * Deterministic canonical serialization: object keys sorted recursively so the
 * hash is stable even after the snapshot round-trips through Postgres JSONB
 * (which does not preserve key order). Array order is significant and kept.
 */
export function canonicalSnapshotJson(snapshot: InvoiceSnapshot): string {
  return JSON.stringify(sortKeys(snapshot));
}

export function sha256Hex(input: string | Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}
