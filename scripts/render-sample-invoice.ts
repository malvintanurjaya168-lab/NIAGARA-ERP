// Step 13.1 verification helper: renders a sample commercial invoice PDF from
// a non-production fixture and writes it to a local file for inspection.
// Usage: npx tsx scripts/render-sample-invoice.ts [out.pdf]
import { writeFileSync } from "node:fs";
import { Prisma } from "../src/generated/prisma/client";
import {
  buildInvoiceSnapshot,
  sha256Hex,
} from "../src/lib/invoices/snapshot";
import { renderInvoicePdf } from "../src/lib/invoices/pdf";

const d = (v: string | number) => new Prisma.Decimal(v);

const sale = {
  transactionNumber: "TRX-20261115-0001",
  soldAt: new Date("2026-11-15T03:00:00.000Z"),
  paymentMethod: "QRIS",
  status: "COMPLETED",
  totalAmount: d("12575000"),
  outputVatTotal: d("1365000"),
  voidedAt: null,
  voidReason: null,
  customerNameSnapshot: "Toko Sinar Abadi",
  customerAddressSnapshot: "Jl. Merdeka No. 12, Bandung",
  customerNpwpSnapshot: "02.123.456.7-890.000",
  company: {
    name: "PT NIAGARA DISTRIBUSI",
    address: "Jl. Industri Raya Kav. 4, Jakarta Timur",
    phone: "021-5551234",
    contactEmail: "sales@niagara.example",
    companyTaxProfile: { npwp: "01.987.654.3-210.000" },
  },
  items: [
    {
      productNameSnapshot: "Beras Premium Pandan Wangi 5kg",
      skuSnapshot: "BRG-001",
      unitSnapshot: "karung",
      quantity: d("40"),
      baseQuantity: d("200"),
      conversionFactorSnapshot: d("5"),
      sellingPriceSnapshot: d("295000"),
      subtotal: d("11800000"),
      vatAmount: d("1298000"),
      netAmount: d("11800000"),
      vatRate: d("0.11"),
      dppMethod: "DPP_NILAI_LAIN",
    },
    {
      productNameSnapshot: "Minyak Goreng Sawit 2L",
      skuSnapshot: "MNG-014",
      unitSnapshot: "dus",
      quantity: d("25"),
      baseQuantity: d("25"),
      conversionFactorSnapshot: d("1"),
      sellingPriceSnapshot: d("62000"),
      subtotal: d("1550000"),
      vatAmount: d("170500"),
      netAmount: d("1550000"),
      vatRate: d("0.11"),
      dppMethod: "DPP_NILAI_LAIN",
    },
    {
      productNameSnapshot: "Gula Pasir Kristal 1kg dengan nama produk yang sengaja dibuat sangat panjang untuk menguji pembungkusan teks pada tabel invoice multi-halaman",
      skuSnapshot: "GLR-777-SKUSANGATPANJANG",
      unitSnapshot: "pack",
      quantity: d("10"),
      baseQuantity: d("10"),
      conversionFactorSnapshot: d("1"),
      sellingPriceSnapshot: d("17000"),
      subtotal: d("170000"),
      vatAmount: d("18700"),
      netAmount: d("170000"),
      vatRate: d("0.11"),
      dppMethod: "DPP_NILAI_LAIN",
    },
  ],
} as Parameters<typeof buildInvoiceSnapshot>[0]["sale"];

const snapshot = buildInvoiceSnapshot({
  invoiceNumber: "INV-202611-0001",
  version: 1,
  issuedAt: new Date("2026-11-15T10:00:00.000Z"),
  sale,
});

const bytes = await renderInvoicePdf(snapshot);
const out = process.argv[2] ?? "sample-invoice.pdf";
writeFileSync(out, bytes);
console.log(`wrote ${out} (${bytes.length} bytes)`);
console.log(`pdfSha256: ${sha256Hex(bytes)}`);
console.log(`snapshotSha256: ${sha256Hex(Buffer.from(JSON.stringify(snapshot)))}`);
