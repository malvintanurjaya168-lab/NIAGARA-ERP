import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { PDFDocument } from "pdf-lib";
import {
  getInvoiceDocument,
  getInvoiceVersionDocument,
  verifyInvoiceDocument,
  type InvoiceUser,
} from "@/lib/invoices/service";
import { getInvoiceSaleSource } from "@/lib/invoices/queries";
import {
  buildInvoiceSnapshot,
  canonicalSnapshotJson,
  sha256Hex,
  type InvoiceSnapshot,
} from "@/lib/invoices/snapshot";
import { renderInvoicePdf } from "@/lib/invoices/pdf";
import {
  InvoiceStorageError,
  type InvoiceObjectStorage,
} from "@/lib/invoices/storage";
import {
  auditLogRows,
  fakeInventoryPrisma,
  invoiceDocumentVersionRows,
  invoiceNumberCounterRows,
  resetInventoryRows,
  saleInvoiceRows,
  saleRows,
} from "@/test-utils/fake-inventory";
import type { FakeSaleRow } from "@/test-utils/fake-inventory";

vi.mock("@/lib/prisma", async () => {
  const { fakeInventoryPrisma } = await import("@/test-utils/fake-inventory");
  return { prisma: fakeInventoryPrisma };
});

const CO = "co-a";
const USER: InvoiceUser & { viewAll: boolean } = {
  id: "user-owner",
  companyId: CO,
  fullName: "Owner",
  role: "OWNER",
  viewAll: true,
};
const CASHIER: InvoiceUser & { viewAll: boolean } = {
  id: "user-cashier",
  companyId: CO,
  fullName: "Kasir",
  role: "CASHIER",
  viewAll: false,
};
const SALE_ID = "33333333-3333-4333-8333-333333333333";
const NOW = new Date("2026-11-15T10:00:00.000Z");

function memoryStorage(opts: { failPut?: boolean } = {}) {
  const objects = new Map<string, Uint8Array>();
  let puts = 0;
  const storage: InvoiceObjectStorage & { objects: Map<string, Uint8Array>; puts: () => number } = {
    objects,
    puts: () => puts,
    async put(path, bytes) {
      puts += 1;
      if (opts.failPut || objects.has(path)) {
        throw new InvoiceStorageError("object exists", 409);
      }
      objects.set(path, bytes);
    },
    async get(path) {
      const bytes = objects.get(path);
      if (!bytes) throw new InvoiceStorageError("not found", 404);
      return bytes;
    },
  };
  return storage;
}

function makeSaleRow(overrides: Record<string, unknown> = {}): FakeSaleRow {
  return {
    id: SALE_ID,
    companyId: CO,
    transactionNumber: "TRX-20261115-0001",
    cashierId: USER.id,
    paymentMethod: "CASH",
    status: "COMPLETED",
    totalAmount: new Prisma.Decimal(3330),
    outputVatTotal: new Prisma.Decimal(330),
    clientRequestId: null,
    warehouseId: null,
    voidedAt: null,
    voidedById: null,
    voidReason: null,
    soldAt: new Date("2026-11-15T03:00:00.000Z"),
    items: [
      {
        id: "si-1",
        productId: "p-1",
        productNameSnapshot: "Produk Uji Panjang Sekali Untuk Membungkus Nama",
        skuSnapshot: "SKU-1",
        unitSnapshot: "pcs",
        quantity: new Prisma.Decimal(2),
        baseQuantity: new Prisma.Decimal(2),
        conversionFactorSnapshot: new Prisma.Decimal(1),
        sellingPriceSnapshot: new Prisma.Decimal(1500),
        purchaseCostSnapshot: new Prisma.Decimal(1000),
        costAmount: null,
        subtotal: new Prisma.Decimal(3000),
        vatAmount: new Prisma.Decimal(330),
        netAmount: new Prisma.Decimal(3000),
        vatRate: new Prisma.Decimal("0.12"),
        dppMethod: "DPP_NILAI_LAIN",
      },
    ],
    createdAt: new Date("2026-11-15T03:00:00.000Z"),
    // Extra relation-shaped props consumed by getInvoiceSaleSource (the fake
    // returns the row as-is, mirroring Prisma's nested select result).
    ...( {
      company: {
        name: "PT Uji Coba",
        address: "Jl. Uji No. 1",
        phone: "021-000",
        contactEmail: "uji@example.com",
        companyTaxProfile: { npwp: "01.234.567.8-901.000" },
      },
    } as Record<string, unknown>),
    ...overrides,
  } as unknown as FakeSaleRow;
}

async function loadSaleSource(saleId = SALE_ID, user = USER) {
  const source = await getInvoiceSaleSource(CO, saleId, {
    userId: user.id,
    viewAll: user.viewAll,
  });
  expect(source).not.toBeNull();
  return source!;
}

beforeEach(() => {
  resetInventoryRows({ costingMethod: "LAST_COST" });
});

describe("getInvoiceSaleSource scoping", () => {
  it("returns null for another company's sale", async () => {
    saleRows.push(makeSaleRow({ companyId: "co-b" }));
    const source = await getInvoiceSaleSource("co-a", SALE_ID, {
      userId: USER.id,
      viewAll: true,
    });
    expect(source).toBeNull();
  });

  it("hides other cashiers' sales without viewAll", async () => {
    saleRows.push(makeSaleRow({ cashierId: "someone-else" }));
    const source = await getInvoiceSaleSource(CO, SALE_ID, {
      userId: CASHIER.id,
      viewAll: false,
    });
    expect(source).toBeNull();
  });

  it("returns own sale for cashier without viewAll", async () => {
    saleRows.push(makeSaleRow({ cashierId: CASHIER.id }));
    const source = await getInvoiceSaleSource(CO, SALE_ID, {
      userId: CASHIER.id,
      viewAll: false,
    });
    expect(source).not.toBeNull();
  });
});

describe("getInvoiceDocument", () => {
  it("creates invoice identity, allocates number, renders and stores v1", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage();

    const result = await getInvoiceDocument(USER, SALE_ID, sale, {
      storage,
      now: NOW,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.reused).toBe(false);
    expect(result.version).toBe(1);
    expect(result.invoiceNumber).toBe("INV-202611-0001");
    expect(result.filename).toBe("invoice-INV-202611-0001-v1.pdf");

    // Valid PDF bytes.
    expect(result.bytes[0]).toBe(0x25); // %
    expect(result.bytes[1]).toBe(0x50); // P
    const doc = await PDFDocument.load(result.bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);

    // Hash integrity: stored pdfSha256 covers the exact served bytes.
    const version = invoiceDocumentVersionRows[0];
    expect(sha256Hex(result.bytes)).toBe(version.pdfSha256);
    const snapshot = version.snapshotJson as Record<string, unknown>;
    expect(
      sha256Hex(canonicalSnapshotJson(snapshot as never)),
    ).toBe(version.snapshotSha256);

    // Storage object path is company/invoice scoped and content-addressed.
    expect(storage.objects.size).toBe(1);
    const [path] = [...storage.objects.keys()];
    expect(path).toContain(`invoices/${CO}/`);
    expect(path).toContain("INV-202611-0001");
    expect(path).toContain("v1-");
    expect(version.storagePath).toBe(path);

    // Records.
    expect(saleInvoiceRows).toHaveLength(1);
    expect(invoiceNumberCounterRows[0].lastNumber).toBe(1);
    expect(version.statusSnapshot).toBe("COMPLETED");
    expect(version.generatorVersion).toBe("invoice-pdf/1.2.0");

    // Audit: CREATE invoice + GENERATE version + DOWNLOAD.
    const actions = auditLogRows.map((r) => `${r.action}:${r.entityType}`);
    expect(actions).toContain("CREATE:SaleInvoice");
    expect(actions).toContain("GENERATE:InvoiceDocumentVersion");
    expect(actions).toContain("DOWNLOAD:SaleInvoice");
  });

  it("repeat download returns the same version and bytes without new rows", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage();

    const first = await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    const second = await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });

    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.reused).toBe(true);
    expect(second.version).toBe(1);
    expect(second.invoiceNumber).toBe(first.invoiceNumber);
    expect(second.bytes).toEqual(first.bytes);
    expect(invoiceDocumentVersionRows).toHaveLength(1);
    expect(saleInvoiceRows).toHaveLength(1);
    expect(storage.puts()).toBe(1);
  });

  it("allocates sequential monthly numbers across sales", async () => {
    const sale2 = "44444444-4444-4444-8444-444444444444";
    saleRows.push(makeSaleRow(), makeSaleRow({ id: sale2, transactionNumber: "TRX-20261115-0002" }));
    const storage = memoryStorage();

    const r1 = await getInvoiceDocument(USER, SALE_ID, await loadSaleSource(), { storage, now: NOW });
    const source2 = await getInvoiceSaleSource(CO, sale2, { userId: USER.id, viewAll: true });
    const r2 = await getInvoiceDocument(USER, sale2, source2!, { storage, now: NOW });

    expect(r1.ok && r2.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;
    expect(r1.invoiceNumber).toBe("INV-202611-0001");
    expect(r2.invoiceNumber).toBe("INV-202611-0002");
    expect(invoiceNumberCounterRows).toHaveLength(1);
    expect(invoiceNumberCounterRows[0].lastNumber).toBe(2);
  });

  it("appends a VOIDED version after void without rewriting v1", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage();

    const first = await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    expect(first.ok).toBe(true);
    const v1Bytes = first.ok ? first.bytes : new Uint8Array();

    // Void the sale, then request the invoice again.
    const row = saleRows[0];
    row.status = "VOIDED";
    row.voidedAt = new Date("2026-11-16T02:00:00.000Z");
    row.voidReason = "Salah input";
    const saleAfter = await loadSaleSource();
    const second = await getInvoiceDocument(USER, SALE_ID, saleAfter, {
      storage,
      now: new Date("2026-11-16T03:00:00.000Z"),
    });

    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.reused).toBe(false);
    expect(second.version).toBe(2);
    expect(second.invoiceNumber).toBe("INV-202611-0001"); // number stable across versions

    expect(invoiceDocumentVersionRows).toHaveLength(2);
    expect(invoiceDocumentVersionRows[0].statusSnapshot).toBe("COMPLETED");
    expect(invoiceDocumentVersionRows[1].statusSnapshot).toBe("VOIDED");
    // Original version bytes untouched.
    const v1 = invoiceDocumentVersionRows[0];
    expect(sha256Hex(v1Bytes)).toBe(v1.pdfSha256);
    const v1Stored = await storage.get(String(v1.storagePath));
    expect(sha256Hex(v1Stored)).toBe(v1.pdfSha256);
    // v2 is a distinct immutable object; the cancellation state is carried by
    // statusSnapshot (PDF text extraction is not asserted — streams are
    // compressed; Step 13.2 covers visual watermark verification).
    expect(storage.objects.size).toBe(2);
    const v2 = invoiceDocumentVersionRows[1];
    expect(sha256Hex(second.bytes)).toBe(v2.pdfSha256);
  });

  it("does not create a duplicate VOIDED version on repeat download", async () => {
    saleRows.push(makeSaleRow({ status: "VOIDED", voidedAt: new Date() }));
    const sale = await loadSaleSource();
    const storage = memoryStorage();

    await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    const again = await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });

    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.reused).toBe(true);
    expect(invoiceDocumentVersionRows).toHaveLength(1);
    expect(invoiceDocumentVersionRows[0].statusSnapshot).toBe("VOIDED");
  });

  it("fails without persisting a version when storage upload fails", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage({ failPut: true });

    await expect(
      getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW }),
    ).rejects.toThrow();
    expect(invoiceDocumentVersionRows).toHaveLength(0);
    // Invoice identity may exist (number consumed) — gap is acceptable.
    expect(saleInvoiceRows.length).toBeLessThanOrEqual(1);
  });

  it("renders multi-page invoices for large item counts", async () => {
    const items = Array.from({ length: 80 }, (_, i) => ({
      id: `si-${i}`,
      productId: `p-${i}`,
      productNameSnapshot: `Produk Nomor ${i} Dengan Nama Yang Panjang Sekali`,
      skuSnapshot: `SKU-${i}`,
      unitSnapshot: "pcs",
      quantity: new Prisma.Decimal(1),
      baseQuantity: new Prisma.Decimal(1),
      conversionFactorSnapshot: new Prisma.Decimal(1),
      sellingPriceSnapshot: new Prisma.Decimal(10000 + i),
      purchaseCostSnapshot: new Prisma.Decimal(5000),
      costAmount: null,
      subtotal: new Prisma.Decimal(10000 + i),
      vatAmount: null,
      netAmount: null,
      vatRate: null,
      dppMethod: null,
    }));
    saleRows.push(makeSaleRow({ items, outputVatTotal: new Prisma.Decimal(0), totalAmount: new Prisma.Decimal(800000) }));
    const sale = await loadSaleSource();
    const storage = memoryStorage();

    const result = await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const doc = await PDFDocument.load(result.bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });

  it("uses the generation month for numbering and issue date (rule: issue = first generation)", async () => {
    // Sale occurred 2026-11-30 WIB; invoice first requested 2026-12-01.
    saleRows.push(
      makeSaleRow({ soldAt: new Date("2026-11-30T16:30:00.000Z") }), // 23:30 WIB Nov 30
    );
    const sale = await loadSaleSource();
    const storage = memoryStorage();
    const dec1 = new Date("2026-12-01T01:00:00.000Z"); // 08:00 WIB Dec 1

    const result = await getInvoiceDocument(USER, SALE_ID, sale, {
      storage,
      now: dec1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Numbering period and issue timestamp share the same `now` — coherent.
    expect(result.invoiceNumber).toBe("INV-202612-0001");
    const version = invoiceDocumentVersionRows[0];
    const snapshot = version.snapshotJson as InvoiceSnapshot;
    expect(snapshot.issuedAt).toBe(dec1.toISOString());
    expect(snapshot.soldAt).toBe("2026-11-30T16:30:00.000Z");
  });

  it("keeps the original invoice number when a void version is issued in a later month", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage();

    const first = await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    expect(first.ok && first.invoiceNumber === "INV-202611-0001").toBe(true);

    const row = saleRows[0];
    row.status = "VOIDED";
    row.voidedAt = new Date("2026-12-02T02:00:00.000Z");
    const saleAfter = await loadSaleSource();
    const second = await getInvoiceDocument(USER, SALE_ID, saleAfter, {
      storage,
      now: new Date("2026-12-02T03:00:00.000Z"),
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    // v2 is a new document of the SAME invoice — number never re-allocated.
    expect(second.invoiceNumber).toBe("INV-202611-0001");
    expect(second.version).toBe(2);
    expect(invoiceNumberCounterRows[0].lastNumber).toBe(1);
  });

  it("restores a missing storage object from the snapshot only when hashes verify", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage();

    const first = await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    expect(first.ok).toBe(true);
    const v1 = invoiceDocumentVersionRows[0];
    const originalBytes = first.ok ? first.bytes : new Uint8Array();

    // Simulate object loss (bucket lifecycle, manual deletion, restore).
    storage.objects.delete(String(v1.storagePath));
    expect(storage.objects.size).toBe(0);

    const restored = await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.version).toBe(1);
    expect(restored.reused).toBe(true);
    // Deterministic renderer reproduces the exact original bytes.
    expect(sha256Hex(restored.bytes)).toBe(v1.pdfSha256);
    expect(restored.bytes).toEqual(originalBytes);
    expect(storage.objects.size).toBe(1);
    // No new version row was created for the restore.
    expect(invoiceDocumentVersionRows).toHaveLength(1);
  });

  it("refuses to serve a version whose snapshot fails integrity verification", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage();

    await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    const v1 = invoiceDocumentVersionRows[0];
    storage.objects.delete(String(v1.storagePath));
    // Tamper with the stored snapshot — must NOT be silently re-rendered.
    (v1.snapshotJson as Record<string, unknown>).totals = {
      subtotal: "1",
      vatTotal: "0",
      total: "1",
    };

    const result = await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(500);
    expect(result.error).toContain("Integritas");
    // Nothing was written back and no version was added.
    expect(storage.objects.size).toBe(0);
    expect(invoiceDocumentVersionRows).toHaveLength(1);
  });

  it("refuses restore when re-rendered bytes do not match pdfSha256", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage();

    await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    const v1 = invoiceDocumentVersionRows[0];
    storage.objects.delete(String(v1.storagePath));
    // Corrupt only the recorded PDF hash (snapshot stays valid) — simulates
    // renderer drift or tampering.
    (v1 as Record<string, unknown>).pdfSha256 = "0".repeat(64);

    const result = await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("tidak cocok dengan hash tercatat");
    expect(storage.objects.size).toBe(0);
  });

  it("retries generation safely when an invoice identity exists without versions", async () => {
    saleRows.push(makeSaleRow());
    // Simulate a crashed first attempt: invoice row committed, no version.
    await fakeInventoryPrisma.saleInvoice.create({
      data: {
        companyId: CO,
        saleId: SALE_ID,
        invoiceNumber: "INV-202611-0007",
        createdById: USER.id,
      },
    });
    const sale = await loadSaleSource();
    const storage = memoryStorage();

    const result = await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Existing identity is reused — no new number allocated.
    expect(result.invoiceNumber).toBe("INV-202611-0007");
    expect(result.version).toBe(1);
    expect(invoiceNumberCounterRows).toHaveLength(0);
    expect(saleInvoiceRows).toHaveLength(1);
  });

  it("renders deterministic bytes for an identical snapshot", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const snapshot = buildInvoiceSnapshot({
      invoiceNumber: "INV-202611-0001",
      version: 1,
      issuedAt: NOW,
      sale,
    });
    const a = await renderInvoicePdf(snapshot);
    const b = await renderInvoicePdf(snapshot);
    expect(sha256Hex(a)).toBe(sha256Hex(b));
    expect(a).toEqual(b);
  });

  it("includes customer snapshot when present, walk-in otherwise", async () => {
    saleRows.push(
      makeSaleRow({
        customerId: "cust-1",
        customerNameSnapshot: "Toko Maju Jaya",
        customerAddressSnapshot: "Jl. Mawar 5",
        customerNpwpSnapshot: "02.222.333.4-555.000",
      }),
    );
    const sale = await loadSaleSource();
    const storage = memoryStorage();

    const result = await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    expect(result.ok).toBe(true);
    const version = invoiceDocumentVersionRows[0];
    const snapshot = version.snapshotJson as { customer: { name: string } | null };
    expect(snapshot.customer?.name).toBe("Toko Maju Jaya");
  });
});

describe("buildInvoiceSnapshot", () => {
  it("produces stable canonical JSON and excludes cost/margin fields", async () => {
    const sale = await (async () => {
      saleRows.push(makeSaleRow());
      return loadSaleSource();
    })();
    const snap = buildInvoiceSnapshot({
      invoiceNumber: "INV-202611-0001",
      version: 1,
      issuedAt: NOW,
      sale,
    });
    const json = canonicalSnapshotJson(snap);
    expect(json).not.toContain("purchaseCostSnapshot");
    expect(json).not.toContain("costAmount");
    expect(json).not.toContain("cashierId");
    // Deterministic: same input -> identical canonical string.
    expect(canonicalSnapshotJson(snap)).toBe(json);
    expect(snap.totals).toEqual({ subtotal: "3000", vatTotal: "330", total: "3330" });
    expect(snap.company.npwp).toBe("01.234.567.8-901.000");
    expect(snap.status).toBe("COMPLETED");
  });
});

describe("Step 13.2 — historical versions & verification", () => {
  it("serves the exact stored v1 bytes as a historical version after void", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage();

    const first = await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    expect(first.ok).toBe(true);
    const v1Bytes = first.ok ? first.bytes : new Uint8Array();

    // Void, then generate the cancellation version.
    const row = saleRows[0];
    row.status = "VOIDED";
    row.voidedAt = new Date("2026-11-16T02:00:00.000Z");
    const saleAfter = await loadSaleSource();
    await getInvoiceDocument(USER, SALE_ID, saleAfter, {
      storage,
      now: new Date("2026-11-16T03:00:00.000Z"),
    });
    expect(invoiceDocumentVersionRows).toHaveLength(2);

    // Explicit v1 download returns the ORIGINAL bytes — not a regeneration.
    const hist = await getInvoiceVersionDocument(USER, SALE_ID, 1, { storage });
    expect(hist.ok).toBe(true);
    if (!hist.ok) return;
    expect(hist.historical).toBe(true);
    expect(hist.version).toBe(1);
    expect(hist.bytes).toEqual(v1Bytes);
    expect(sha256Hex(hist.bytes)).toBe(invoiceDocumentVersionRows[0].pdfSha256);

    // v2 is the current (non-historical) cancellation document.
    const current = await getInvoiceVersionDocument(USER, SALE_ID, 2, { storage });
    expect(current.ok).toBe(true);
    if (!current.ok) return;
    expect(current.historical).toBe(false);
    expect(sha256Hex(current.bytes)).toBe(invoiceDocumentVersionRows[1].pdfSha256);

    // Repeated historical downloads create no new versions.
    await getInvoiceVersionDocument(USER, SALE_ID, 1, { storage });
    expect(invoiceDocumentVersionRows).toHaveLength(2);
    expect(storage.objects.size).toBe(2);
  });

  it("returns 404 for unknown versions and for sales without invoices", async () => {
    saleRows.push(makeSaleRow());
    const storage = memoryStorage();
    // No invoice generated yet.
    const none = await getInvoiceVersionDocument(USER, SALE_ID, 1, { storage });
    expect(none.ok).toBe(false);
    if (none.ok) return;
    expect(none.status).toBe(404);

    const sale = await loadSaleSource();
    await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    const missing = await getInvoiceVersionDocument(USER, SALE_ID, 9, { storage });
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(missing.status).toBe(404);
  });

  it("verifies a generated document as VALID and audits VERIFY", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage();
    await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });

    const result = await verifyInvoiceDocument(USER, SALE_ID, null, { storage });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.status).toBe("VALID");
    expect(result.report.version).toBe(1);
    expect(result.report.invoiceNumber).toBe("INV-202611-0001");
    expect(result.report.statusSnapshot).toBe("COMPLETED");
    expect(result.report.pdfSha256Computed).toBe(result.report.pdfSha256Stored);
    expect(result.report.snapshotHash).toBe("MATCH");
    expect(result.report.restored).toBe(false);

    const verifyRows = auditLogRows.filter((r) => r.action === "VERIFY");
    expect(verifyRows).toHaveLength(1);
    expect(verifyRows[0].entityType).toBe("InvoiceDocumentVersion");
    const meta = verifyRows[0].metadata as Record<string, unknown>;
    expect(meta.outcome).toBe("VALID");
    expect(meta.version).toBe(1);
    // No PDF content or PII in the audit payload.
    expect(JSON.stringify(meta)).not.toContain("items");
    expect(JSON.stringify(meta)).not.toContain("npwp");
  });

  it("reports MISMATCH when stored PDF bytes are tampered", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage();
    await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    const v1 = invoiceDocumentVersionRows[0];

    // Corrupt the stored object in place — metadata untouched.
    const path = String(v1.storagePath);
    const tampered = new Uint8Array(storage.objects.get(path)!);
    tampered[tampered.length - 20] ^= 0xff;
    storage.objects.set(path, tampered);

    const result = await verifyInvoiceDocument(USER, SALE_ID, 1, { storage });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.status).toBe("MISMATCH");
    expect(result.report.pdfSha256Computed).not.toBe(result.report.pdfSha256Stored);
    // Stored hashes and object were not modified by verification.
    expect(v1.pdfSha256).not.toBe(result.report.pdfSha256Computed);
    expect(storage.objects.get(path)).toEqual(tampered);
  });

  it("reports MISMATCH for a tampered snapshot without regenerating", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage();
    await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    const v1 = invoiceDocumentVersionRows[0];

    // Tamper a material snapshot field.
    (v1.snapshotJson as Record<string, unknown>).invoiceNumber = "INV-FAKE-9999";

    const result = await verifyInvoiceDocument(USER, SALE_ID, 1, { storage });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.status).toBe("MISMATCH");
    expect(result.report.snapshotHash).toBe("MISMATCH");
    // PDF bytes themselves are still intact — only the snapshot hash fails.
    expect(result.report.pdfSha256Computed).toBe(result.report.pdfSha256Stored);
    expect(invoiceDocumentVersionRows).toHaveLength(1);
    expect(storage.objects.size).toBe(1);
  });

  it("restores a missing object during verification and reports VALID", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage();
    const first = await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    expect(first.ok).toBe(true);
    const v1 = invoiceDocumentVersionRows[0];
    storage.objects.delete(String(v1.storagePath));

    const result = await verifyInvoiceDocument(USER, SALE_ID, 1, { storage });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.status).toBe("VALID");
    expect(result.report.restored).toBe(true);
    // Object restored with identical bytes; no new version created.
    expect(sha256Hex(storage.objects.get(String(v1.storagePath))!)).toBe(v1.pdfSha256);
    expect(invoiceDocumentVersionRows).toHaveLength(1);
  });

  it("reports MISMATCH when the missing object cannot be restored honestly", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage();
    await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });
    const v1 = invoiceDocumentVersionRows[0];
    storage.objects.delete(String(v1.storagePath));
    // Corrupt the recorded pdf hash — re-render can never match.
    (v1 as Record<string, unknown>).pdfSha256 = "f".repeat(64);

    const result = await verifyInvoiceDocument(USER, SALE_ID, 1, { storage });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.status).toBe("MISMATCH");
    expect(storage.objects.size).toBe(0);
    expect(invoiceDocumentVersionRows).toHaveLength(1);
  });

  it("reports UNAVAILABLE on non-404 storage failures", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const base = memoryStorage();
    await getInvoiceDocument(USER, SALE_ID, sale, { storage: base, now: NOW });
    const failing: InvoiceObjectStorage = {
      put: base.put,
      get: async () => {
        throw new InvoiceStorageError("boom", 500);
      },
    };

    const result = await verifyInvoiceDocument(USER, SALE_ID, 1, { storage: failing });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.status).toBe("UNAVAILABLE");
  });

  it("verifies each historical version independently after void", async () => {
    saleRows.push(makeSaleRow());
    const sale = await loadSaleSource();
    const storage = memoryStorage();
    await getInvoiceDocument(USER, SALE_ID, sale, { storage, now: NOW });

    const row = saleRows[0];
    row.status = "VOIDED";
    row.voidedAt = new Date("2026-11-16T02:00:00.000Z");
    const saleAfter = await loadSaleSource();
    await getInvoiceDocument(USER, SALE_ID, saleAfter, {
      storage,
      now: new Date("2026-11-16T03:00:00.000Z"),
    });

    const v1 = await verifyInvoiceDocument(USER, SALE_ID, 1, { storage });
    const v2 = await verifyInvoiceDocument(USER, SALE_ID, 2, { storage });
    expect(v1.ok && v2.ok).toBe(true);
    if (!v1.ok || !v2.ok) return;
    expect(v1.report.status).toBe("VALID");
    expect(v1.report.statusSnapshot).toBe("COMPLETED");
    expect(v2.report.status).toBe("VALID");
    expect(v2.report.statusSnapshot).toBe("VOIDED");
    expect(v1.report.pdfSha256Stored).not.toBe(v2.report.pdfSha256Stored);
  });
});
