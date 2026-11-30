// Step 13.1R verification helper: renders representative NON-PRODUCTION
// invoice PDF fixtures for visual/layout inspection. Writes PDFs to the
// directory given as argv[2] (default: ./invoice-fixtures-out).
// Usage: npx tsx scripts/render-invoice-fixtures.ts [outdir]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Prisma } from "../src/generated/prisma/client";
import {
  buildInvoiceSnapshot,
  sha256Hex,
  type InvoiceSnapshot,
} from "../src/lib/invoices/snapshot";
import { renderInvoicePdf } from "../src/lib/invoices/pdf";

const d = (v: string | number) => new Prisma.Decimal(v);

type SaleFixture = Parameters<typeof buildInvoiceSnapshot>[0]["sale"];

function baseSale(overrides: Partial<SaleFixture> = {}): SaleFixture {
  return {
    transactionNumber: "TRX-20261115-0001",
    soldAt: new Date("2026-11-15T03:00:00.000Z"),
    paymentMethod: "QRIS",
    status: "COMPLETED",
    totalAmount: d("14885000"), // 13.520.000 net + 1.365.000 PPN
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
        vatRate: d("0.12"),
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
        vatRate: d("0.12"),
        dppMethod: "DPP_NILAI_LAIN",
      },
      {
        productNameSnapshot:
          "Gula Pasir Kristal 1kg dengan nama produk yang sengaja dibuat sangat panjang untuk menguji pembungkusan teks pada tabel invoice multi-halaman",
        skuSnapshot: "GLR-777-SKUSANGATPANJANGUNBROKEN",
        unitSnapshot: "pack",
        quantity: d("10"),
        baseQuantity: d("10"),
        conversionFactorSnapshot: d("1"),
        sellingPriceSnapshot: d("17000"),
        subtotal: d("170000"),
        vatAmount: d("18700"),
        netAmount: d("170000"),
        vatRate: d("0.12"),
        dppMethod: "DPP_NILAI_LAIN",
      },
    ],
    ...overrides,
  } as SaleFixture;
}

function item(i: number, withVat: boolean) {
  return {
    productNameSnapshot: `Produk Uji Nomor ${i} - Bahan Pokok Panjang`,
    skuSnapshot: `SKU-${String(i).padStart(4, "0")}`,
    unitSnapshot: i % 3 === 0 ? "dus" : "pcs",
    quantity: d("2"),
    baseQuantity: d("2"),
    conversionFactorSnapshot: d("1"),
    sellingPriceSnapshot: d(50000 + i * 1000),
    subtotal: d((50000 + i * 1000) * 2),
    vatAmount: withVat ? d((50000 + i * 1000) * 2 * 0.12) : null,
    netAmount: withVat ? d((50000 + i * 1000) * 2) : null,
    vatRate: withVat ? d("0.12") : null,
    dppMethod: withVat ? "DPP_NILAI_LAIN" : null,
  };
}

const fixtures: { name: string; snapshot: InvoiceSnapshot }[] = [];

function snap(name: string, sale: SaleFixture, version = 1): InvoiceSnapshot {
  return buildInvoiceSnapshot({
    invoiceNumber: "INV-202611-0001",
    version,
    issuedAt: new Date("2026-11-15T10:00:00.000Z"),
    sale,
  });
}

fixtures.push({ name: "01-one-page-vat", snapshot: snap("x", baseSale()) });

fixtures.push({
  name: "02-multi-page-80",
  snapshot: snap("x", baseSale({ items: Array.from({ length: 80 }, (_, i) => item(i, true)) })),
});

fixtures.push({
  name: "03-long-names",
  snapshot: snap(
    "x",
    baseSale({
      customerNameSnapshot:
        "CV Koperasi Simpan Pinjam Mahir Mandiri Sejahtera Bersama Yang Bertumbuh Pesat",
      company: {
        name: "PT DISTRIBUSI DAN PERDAGANGAN BESAR REPUBLIK INDONESIA CABANG UTAMA",
        address: "Jl. Raya Industri No. 123456789, Kawasan Berikat Nusantara, Jakarta Timur",
        phone: "021-5551234",
        contactEmail: "sales@niagara.example",
        companyTaxProfile: { npwp: "01.987.654.3-210.000" },
      },
    }),
  ),
});

fixtures.push({
  name: "04-non-vat-walkin",
  snapshot: snap(
    "x",
    baseSale({
      customerNameSnapshot: null,
      customerAddressSnapshot: null,
      customerNpwpSnapshot: null,
      outputVatTotal: d("0"),
      items: [item(1, false), item(2, false)],
    }),
  ),
});

fixtures.push({
  name: "05-voided",
  snapshot: snap(
    "x",
    baseSale({
      status: "VOIDED",
      voidedAt: new Date("2026-11-16T02:00:00.000Z"),
      voidReason: "Salah input item oleh kasir",
    }),
    2,
  ),
});

fixtures.push({
  name: "06-voided-multi-page",
  snapshot: snap(
    "x",
    baseSale({
      status: "VOIDED",
      voidedAt: new Date("2026-11-16T02:00:00.000Z"),
      voidReason: "Transaksi dibatalkan karena barang rusak",
      items: Array.from({ length: 80 }, (_, i) => item(i, true)),
    }),
    2,
  ),
});

const outDir = process.argv[2] ?? "invoice-fixtures-out";
mkdirSync(outDir, { recursive: true });

for (const f of fixtures) {
  const bytes = await renderInvoicePdf(f.snapshot);
  const file = join(outDir, `${f.name}.pdf`);
  writeFileSync(file, bytes);
  console.log(`${f.name}.pdf  ${bytes.length} bytes  pdfSha256=${sha256Hex(bytes).slice(0, 16)}…`);
}
console.log(`fixtures written to ${outDir}`);
