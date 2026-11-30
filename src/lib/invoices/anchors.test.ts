import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  registerDocumentAnchor,
  getDocumentAnchorForVersion,
  listDocumentAnchors,
  type AnchorUser,
} from "@/lib/invoices/anchors";
import {
  getInvoiceDocument,
  type InvoiceUser,
} from "@/lib/invoices/service";
import { getInvoiceSaleSource } from "@/lib/invoices/queries";
import {
  InvoiceStorageError,
  type InvoiceObjectStorage,
} from "@/lib/invoices/storage";
import {
  auditLogRows,
  documentAnchorRows,
  fakeInventoryPrisma,
  invoiceDocumentVersionRows,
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
const USER: AnchorUser = {
  id: "user-owner",
  companyId: CO,
  fullName: "Owner",
  role: "OWNER",
  viewAll: true,
};
const CASHIER: AnchorUser = {
  id: "user-cashier",
  companyId: CO,
  fullName: "Kasir",
  role: "CASHIER",
  viewAll: false,
};
const STAFF: AnchorUser = {
  id: "user-staff",
  companyId: CO,
  fullName: "Staff",
  role: "INVENTORY_STAFF",
  viewAll: false,
};
const SALE_ID = "33333333-3333-4333-8333-333333333333";
const NOW = new Date("2026-11-15T10:00:00.000Z");
const ANCHOR_NOW = new Date("2026-11-15T11:00:00.000Z");

function memoryStorage() {
  const objects = new Map<string, Uint8Array>();
  const storage: InvoiceObjectStorage & { objects: Map<string, Uint8Array> } = {
    objects,
    async put(path, bytes) {
      if (objects.has(path)) throw new InvoiceStorageError("exists", 409);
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
        productNameSnapshot: "Produk Uji",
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

async function setupGenerated(storage = memoryStorage()) {
  saleRows.push(makeSaleRow());
  const source = await getInvoiceSaleSource(CO, SALE_ID, {
    userId: USER.id,
    viewAll: true,
  });
  const docUser: InvoiceUser & { viewAll: boolean } = USER;
  const gen = await getInvoiceDocument(docUser, SALE_ID, source!, {
    storage,
    now: NOW,
  });
  expect(gen.ok).toBe(true);
  return storage;
}

beforeEach(() => {
  resetInventoryRows({ costingMethod: "LAST_COST" });
});

describe("registerDocumentAnchor", () => {
  it("registers a verified document as CONFIRMED off-chain record", async () => {
    const storage = await setupGenerated();
    const version = invoiceDocumentVersionRows[0];

    const result = await registerDocumentAnchor(USER, SALE_ID, 1, {
      storage,
      now: ANCHOR_NOW,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.created).toBe(true);
    expect(result.anchor.status).toBe("CONFIRMED");
    expect(result.anchor.provider).toBe("OFFCHAIN_REGISTRY");
    expect(result.anchor.chainId).toBe("OFFCHAIN_REGISTRY");
    expect(result.anchor.anchorTxHash).toBeNull();
    expect(result.anchor.anchoredAt?.toISOString()).toBe(ANCHOR_NOW.toISOString());
    expect(result.anchor.attempts).toBe(1);
    // payloadHash is the version's recorded pdfSha256 — nothing else.
    expect(result.anchor.payloadHash).toBe(version.pdfSha256);
    expect(result.anchor.documentVersionId).toBe(version.id);
    expect(documentAnchorRows).toHaveLength(1);

    // Audit: VERIFY (internal check) + ANCHOR. No PDF bytes / PII.
    const anchorAudit = auditLogRows.find((r) => r.action === "ANCHOR");
    expect(anchorAudit).toBeDefined();
    expect(anchorAudit!.entityType).toBe("DocumentAnchor");
    const meta = anchorAudit!.metadata as Record<string, unknown>;
    expect(meta.provider).toBe("OFFCHAIN_REGISTRY");
    expect(meta.outcome).toBe("CONFIRMED");
    expect(JSON.stringify(meta)).not.toContain("items");
  });

  it("returns the existing record on identical retry without new writes", async () => {
    const storage = await setupGenerated();
    const first = await registerDocumentAnchor(USER, SALE_ID, 1, {
      storage,
      now: ANCHOR_NOW,
    });
    expect(first.ok).toBe(true);
    const anchorAudits = () =>
      auditLogRows.filter((r) => r.action === "ANCHOR").length;
    const auditsAfterFirst = anchorAudits();

    const second = await registerDocumentAnchor(USER, SALE_ID, 1, {
      storage,
      now: new Date("2026-11-16T00:00:00.000Z"),
    });
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.created).toBe(false);
    expect(second.anchor.id).toBe(first.anchor.id);
    expect(documentAnchorRows).toHaveLength(1);
    // No misleading duplicate registration audit.
    expect(anchorAudits()).toBe(auditsAfterFirst);
  });

  it("recovers the winner's record when a concurrent insert loses the race", async () => {
    const storage = await setupGenerated();
    const version = invoiceDocumentVersionRows[0];

    // Simulate the race: a concurrent request committed the winner row
    // BEFORE our pre-check in wall-clock terms but our check still missed it
  // (patched to null once); our INSERT then hits the unique constraint.
    documentAnchorRows.push({
      id: "winner-anchor",
      companyId: CO,
      documentVersionId: version.id,
      status: "CONFIRMED",
      provider: "OFFCHAIN_REGISTRY",
      chainId: "OFFCHAIN_REGISTRY",
      payloadHash: version.pdfSha256,
      anchorTxHash: null,
      anchoredAt: ANCHOR_NOW,
      attempts: 1,
      lastError: null,
      createdAt: ANCHOR_NOW,
      updatedAt: ANCHOR_NOW,
    });

    const delegate = fakeInventoryPrisma.documentAnchor as unknown as {
      findFirst: (args?: unknown) => Promise<unknown>;
      create: (args: { data: Record<string, unknown> }) => Promise<unknown>;
    };
    const originalFind = delegate.findFirst;
    const originalCreate = delegate.create;
    let findCalls = 0;
    delegate.findFirst = async (args?: unknown) => {
      findCalls += 1;
      // First lookup (pre-insert check) misses; post-race lookup sees winner.
      return findCalls === 1 ? null : originalFind(args);
    };
    delegate.create = async () => {
      throw new Prisma.PrismaClientKnownRequestError(
        "Unique constraint failed",
        { code: "P2002", clientVersion: "fake" },
      );
    };
    try {
      const result = await registerDocumentAnchor(USER, SALE_ID, 1, {
        storage,
        now: ANCHOR_NOW,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.created).toBe(false);
      expect(result.anchor.id).toBe("winner-anchor");
      expect(documentAnchorRows).toHaveLength(1);
    } finally {
      delegate.findFirst = originalFind;
      delegate.create = originalCreate;
    }
  });

  it("denies cross-company and other-cashier registration with 404", async () => {
    const storage = memoryStorage();
    saleRows.push(makeSaleRow({ companyId: "co-b" }));
    const foreign = await registerDocumentAnchor(
      { ...USER, companyId: "co-a" },
      SALE_ID,
      1,
      { storage },
    );
    expect(foreign.ok).toBe(false);
    if (foreign.ok) return;
    expect(foreign.status).toBe(404);

    // Same company, different cashier, no viewAll.
    resetInventoryRows({ costingMethod: "LAST_COST" });
    saleRows.push(makeSaleRow({ cashierId: "other-cashier" }));
    const hidden = await registerDocumentAnchor(CASHIER, SALE_ID, 1, { storage });
    expect(hidden.ok).toBe(false);
    if (hidden.ok) return;
    expect(hidden.status).toBe(404);
    expect(documentAnchorRows).toHaveLength(0);
  });

  it("enforces cashier own-sale scope and sales.invoice permission", async () => {
    const storage = memoryStorage();
    // Cashier's own sale → allowed (generates invoice first).
    saleRows.push(makeSaleRow({ cashierId: CASHIER.id }));
    const ownSource = await getInvoiceSaleSource(CO, SALE_ID, {
      userId: CASHIER.id,
      viewAll: false,
    });
    await getInvoiceDocument(CASHIER as unknown as InvoiceUser & { viewAll: boolean }, SALE_ID, ownSource!, {
      storage,
      now: NOW,
    });
    const own = await registerDocumentAnchor(CASHIER, SALE_ID, 1, {
      storage,
      now: ANCHOR_NOW,
    });
    expect(own.ok).toBe(true);

    // Role without sales.invoice → 403.
    const denied = await registerDocumentAnchor(STAFF, SALE_ID, 1, { storage });
    expect(denied.ok).toBe(false);
    if (denied.ok) return;
    expect(denied.status).toBe(403);
    expect(documentAnchorRows).toHaveLength(1);
  });

  it("rejects registration when stored PDF bytes are tampered", async () => {
    const storage = await setupGenerated();
    const version = invoiceDocumentVersionRows[0];
    const path = String(version.storagePath);
    const tampered = new Uint8Array(storage.objects.get(path)!);
    tampered[tampered.length - 20] ^= 0xff;
    storage.objects.set(path, tampered);

    const result = await registerDocumentAnchor(USER, SALE_ID, 1, {
      storage,
      now: ANCHOR_NOW,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(409);
    expect(result.error).toContain("tidak dapat diverifikasi");
    expect(documentAnchorRows).toHaveLength(0);
  });

  it("rejects registration when the snapshot is tampered", async () => {
    const storage = await setupGenerated();
    const version = invoiceDocumentVersionRows[0];
    (version.snapshotJson as Record<string, unknown>).invoiceNumber = "INV-X";

    const result = await registerDocumentAnchor(USER, SALE_ID, 1, {
      storage,
      now: ANCHOR_NOW,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect([409, 503]).toContain(result.status);
    expect(documentAnchorRows).toHaveLength(0);
  });

  it("rejects registration when verification is UNAVAILABLE", async () => {
    const storage = await setupGenerated();
    const failing: InvoiceObjectStorage = {
      put: storage.put.bind(storage),
      get: async () => {
        throw new InvoiceStorageError("boom", 500);
      },
    };
    const result = await registerDocumentAnchor(USER, SALE_ID, 1, {
      storage: failing,
      now: ANCHOR_NOW,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(503);
    expect(documentAnchorRows).toHaveLength(0);
  });

  it("refuses conflicting re-registration with a different payload hash", async () => {
    const storage = await setupGenerated();
    const version = invoiceDocumentVersionRows[0];
    // Pre-seed an inconsistent registry row (e.g. from a buggy/older flow).
    documentAnchorRows.push({
      id: "bad-anchor",
      companyId: CO,
      documentVersionId: version.id,
      status: "CONFIRMED",
      provider: "OFFCHAIN_REGISTRY",
      chainId: "OFFCHAIN_REGISTRY",
      payloadHash: "0".repeat(64),
      anchorTxHash: null,
      anchoredAt: ANCHOR_NOW,
      attempts: 1,
      lastError: null,
      createdAt: ANCHOR_NOW,
      updatedAt: ANCHOR_NOW,
    });

    const result = await registerDocumentAnchor(USER, SALE_ID, 1, {
      storage,
      now: ANCHOR_NOW,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(409);
    // Existing row untouched — payload hash never silently replaced.
    expect(documentAnchorRows[0].payloadHash).toBe("0".repeat(64));
    expect(documentAnchorRows).toHaveLength(1);
  });

  it("scopes registry records to the exact document version", async () => {
    const storage = await setupGenerated();
    // Void → v2 generated.
    saleRows[0].status = "VOIDED";
    saleRows[0].voidedAt = new Date("2026-11-16T02:00:00.000Z");
    const source = await getInvoiceSaleSource(CO, SALE_ID, {
      userId: USER.id,
      viewAll: true,
    });
    await getInvoiceDocument(USER as unknown as InvoiceUser & { viewAll: boolean }, SALE_ID, source!, {
      storage,
      now: new Date("2026-11-16T03:00:00.000Z"),
    });
    expect(invoiceDocumentVersionRows).toHaveLength(2);

    // Register v1 only.
    const r1 = await registerDocumentAnchor(USER, SALE_ID, 1, {
      storage,
      now: ANCHOR_NOW,
    });
    expect(r1.ok).toBe(true);
    const v1Anchor = await getDocumentAnchorForVersion(CO, SALE_ID, 1);
    const v2Anchor = await getDocumentAnchorForVersion(CO, SALE_ID, 2);
    expect(v1Anchor?.documentVersionId).toBe(invoiceDocumentVersionRows[0].id);
    expect(v2Anchor).toBeNull();

    // v2 (voided) registers independently with its own hash.
    const r2 = await registerDocumentAnchor(USER, SALE_ID, 2, {
      storage,
      now: ANCHOR_NOW,
    });
    expect(r2.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;
    expect(r2.anchor.documentVersionId).toBe(invoiceDocumentVersionRows[1].id);
    expect(r2.anchor.payloadHash).not.toBe(r1.anchor.payloadHash);
    expect(documentAnchorRows).toHaveLength(2);
    expect(await listDocumentAnchors(CO, SALE_ID)).toHaveLength(2);
  });

  it("mutates no business records — only anchor row + audit", async () => {
    const storage = await setupGenerated();
    const saleBefore = JSON.stringify(saleRows[0]);
    const versionsBefore = invoiceDocumentVersionRows.length;
    const invoicesBefore = saleInvoiceRows.length;

    const result = await registerDocumentAnchor(USER, SALE_ID, 1, {
      storage,
      now: ANCHOR_NOW,
    });
    expect(result.ok).toBe(true);

    expect(JSON.stringify(saleRows[0])).toBe(saleBefore);
    expect(invoiceDocumentVersionRows).toHaveLength(versionsBefore);
    expect(saleInvoiceRows).toHaveLength(invoicesBefore);
    expect(documentAnchorRows).toHaveLength(1);
    // Audit grew (VERIFY + ANCHOR) but contains no PDF/snapshot payloads.
    const anchorAudit = auditLogRows.find((r) => r.action === "ANCHOR")!;
    expect(JSON.stringify(anchorAudit.metadata)).not.toContain("snapshotJson");
  });

  it("returns 404 when no invoice or version exists", async () => {
    const storage = memoryStorage();
    saleRows.push(makeSaleRow());
    const none = await registerDocumentAnchor(USER, SALE_ID, 1, { storage });
    expect(none.ok).toBe(false);
    if (none.ok) return;
    expect(none.status).toBe(404);

    await getInvoiceDocument(
      USER as unknown as InvoiceUser & { viewAll: boolean },
      SALE_ID,
      (await getInvoiceSaleSource(CO, SALE_ID, {
        userId: USER.id,
        viewAll: true,
      }))!,
      { storage, now: NOW },
    );
    const missing = await registerDocumentAnchor(USER, SALE_ID, 9, { storage });
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(missing.status).toBe(404);
  });
});
