import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { checkoutAction, voidSaleAction } from "@/lib/actions/sales";
import {
  deleteAccountMappingAction,
  upsertAccountMappingAction,
} from "@/lib/actions/account-mappings";
import { writeAuditLog, sanitizeAuditSnapshot } from "@/lib/audit";
import { requireActionUser } from "@/lib/auth-guards";
import { ActionError } from "@/lib/errors";
import { getAuditLogList } from "@/lib/queries/audit-logs";
import {
  auditLogRows,
  fakeInventoryPrisma,
  JOURNAL_TEST_ACCOUNTS,
  makeJournalSeed,
  makeProduct,
  makeProductStock,
  makeWarehouse,
  resetInventoryRows,
  saleRows,
} from "@/test-utils/fake-inventory";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/prisma", async () => {
  const { fakeInventoryPrisma } = await import("@/test-utils/fake-inventory");
  return { prisma: fakeInventoryPrisma };
});

vi.mock("@/lib/auth-guards", () => ({
  requireActionUser: vi.fn(),
  getCurrentUser: vi.fn(),
}));

const requireActionUserMock = vi.mocked(requireActionUser);

const OWNER = {
  id: "user-owner",
  companyId: "co-a",
  fullName: "Owner A",
  email: "owner@a.test",
  role: "OWNER" as const,
  isActive: true,
};

const WH = "55555555-5555-4555-8555-555555555551";
const PROD = "44444444-4444-4444-8444-444444444444";
const CLIENT_REQUEST_ID = "22222222-2222-4222-8222-222222222222";

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function checkoutFd(overrides: Record<string, string> = {}): FormData {
  return fd({
    paymentMethod: "CASH",
    clientRequestId: CLIENT_REQUEST_ID,
    items: JSON.stringify([{ productId: PROD, quantity: 2 }]),
    ...overrides,
  });
}

function seed() {
  const journal = makeJournalSeed("co-a");
  resetInventoryRows({
    warehouses: [
      makeWarehouse({ id: WH, companyId: "co-a", code: "D", isDefault: true }),
    ],
    products: [
      makeProduct({
        id: PROD,
        companyId: "co-a",
        sku: "SKU-1",
        purchasePrice: new Prisma.Decimal(1000),
        sellingPrice: new Prisma.Decimal(1500),
        stockQuantity: new Prisma.Decimal(10),
      }),
    ],
    productStocks: [
      makeProductStock({
        id: "ps-1",
        companyId: "co-a",
        productId: PROD,
        warehouseId: WH,
        quantity: new Prisma.Decimal(10),
      }),
    ],
    accounts: journal.accounts,
    accountMappings: journal.accountMappings,
  });
}

beforeEach(() => {
  requireActionUserMock.mockReset();
  requireActionUserMock.mockResolvedValue(OWNER as never);
});

describe("sanitizeAuditSnapshot", () => {
  it("strips sensitive keys at any depth", () => {
    const result = sanitizeAuditSnapshot({
      name: "Produk",
      passwordHash: "secret-hash",
      nested: { apiKey: "k", token: "t", keep: 1 },
      list: [{ sessionId: "s", ok: true }],
    }) as Record<string, unknown>;
    expect(result.name).toBe("Produk");
    expect(result.passwordHash).toBeUndefined();
    const nested = result.nested as Record<string, unknown>;
    expect(nested.apiKey).toBeUndefined();
    expect(nested.token).toBeUndefined();
    expect(nested.keep).toBe(1);
    const list = result.list as Record<string, unknown>[];
    expect(list[0].sessionId).toBeUndefined();
    expect(list[0].ok).toBe(true);
  });

  it("converts Decimal and Date to JSON-safe values", () => {
    const result = sanitizeAuditSnapshot({
      amount: new Prisma.Decimal("1500.50"),
      at: new Date("2026-01-01T00:00:00Z"),
    }) as Record<string, unknown>;
    expect(result.amount).toBe(1500.5);
    expect(result.at).toBe("2026-01-01T00:00:00.000Z");
  });
});

describe("writeAuditLog", () => {
  it("stores company, actor snapshot, and states", async () => {
    seed();
    const tx = fakeInventoryPrisma as never;
    await writeAuditLog(tx, "co-a", OWNER as never, {
      action: "UPDATE",
      entityType: "Product",
      entityId: PROD,
      description: "Produk diubah.",
      before: { name: "Lama", password: "x" },
      after: { name: "Baru" },
      metadata: { reason: "test" },
    });

    expect(auditLogRows).toHaveLength(1);
    const row = auditLogRows[0];
    expect(row.companyId).toBe("co-a");
    expect(row.actorId).toBe("user-owner");
    expect(row.actorName).toBe("Owner A");
    expect(row.actorRole).toBe("OWNER");
    expect(row.action).toBe("UPDATE");
    expect(row.entityType).toBe("Product");
    expect(row.entityId).toBe(PROD);
    const before = row.beforeState as Record<string, unknown>;
    expect(before.name).toBe("Lama");
    expect(before.password).toBeUndefined();
    expect((row.afterState as Record<string, unknown>).name).toBe("Baru");
  });
});

describe("audit integration with business actions", () => {
  it("checkout writes a CREATE audit row atomically with the sale", async () => {
    seed();
    const result = await checkoutAction(checkoutFd());
    expect(result.ok).toBe(true);

    const saleAudit = auditLogRows.find(
      (row) => row.entityType === "Sale" && row.action === "CREATE",
    );
    expect(saleAudit).toBeDefined();
    expect(saleAudit?.companyId).toBe("co-a");
    expect(saleAudit?.actorId).toBe("user-owner");
    expect(saleAudit?.actorName).toBe("Owner A");
    const after = saleAudit?.afterState as Record<string, unknown>;
    expect(after.transactionNumber).toBe(
      (result as { transactionNumber: string }).transactionNumber,
    );
    expect(after.totalAmount).toBe(3000);
    expect(Array.isArray(after.items)).toBe(true);
  });

  it("audit write failure rolls back the entire sale", async () => {
    seed();
    const original = fakeInventoryPrisma.auditLog.create;
    fakeInventoryPrisma.auditLog.create = (async () => {
      throw new Error("audit unavailable");
    }) as never;
    try {
      const result = await checkoutAction(
        fd({
          paymentMethod: "CASH",
          clientRequestId: "33333333-3333-4333-8333-333333333333",
          items: JSON.stringify([{ productId: PROD, quantity: 1 }]),
        }),
      );
      expect(result.ok).toBe(false);
      expect(saleRows).toHaveLength(0);
      expect(auditLogRows).toHaveLength(0);
    } finally {
      fakeInventoryPrisma.auditLog.create = original;
    }
  });

  it("void writes a VOID audit row", async () => {
    seed();
    const checkout = await checkoutAction(checkoutFd());
    expect(checkout.ok).toBe(true);
    const saleId = (checkout as { saleId: string }).saleId;

    auditLogRows.length = 0;
    const result = await voidSaleAction(undefined, fd({
      saleId,
      reason: "Salah input nominal",
    }));
    expect(result.ok).toBe(true);

    const voidAudit = auditLogRows.find((row) => row.action === "VOID");
    expect(voidAudit).toBeDefined();
    expect(voidAudit?.entityType).toBe("Sale");
    expect(voidAudit?.entityId).toBe(saleId);
    expect((voidAudit?.afterState as Record<string, unknown>).status).toBe(
      "VOIDED",
    );
  });

  it("account mapping upsert and delete write audit rows", async () => {
    seed();
    const ACC = journalSeedAccount();

    const upsert = await upsertAccountMappingAction(undefined, fd({
      purpose: "CASH_RECEIPT_CASH",
      accountId: ACC,
    }));
    expect(upsert.ok).toBe(true);

    const createAudit = auditLogRows.find(
      (row) => row.entityType === "AccountMapping" && row.action === "CREATE",
    );
    expect(createAudit).toBeDefined();
    expect(createAudit?.entityId).toBe("CASH_RECEIPT_CASH");

    auditLogRows.length = 0;
    const del = await deleteAccountMappingAction(undefined, fd({
      purpose: "CASH_RECEIPT_CASH",
    }));
    expect(del.ok).toBe(true);

    const deleteAudit = auditLogRows.find(
      (row) => row.entityType === "AccountMapping" && row.action === "DELETE",
    );
    expect(deleteAudit).toBeDefined();
    expect(deleteAudit?.entityId).toBe("CASH_RECEIPT_CASH");
    const before = deleteAudit?.beforeState as Record<string, unknown>;
    expect(before.accountId).toBe(ACC);
  });

  it("non-OWNER cannot upsert mappings and no audit is written", async () => {
    seed();
    requireActionUserMock.mockRejectedValue(
      new ActionError("Anda tidak memiliki izin.", "FORBIDDEN"),
    );
    const result = await upsertAccountMappingAction(undefined, fd({
      purpose: "CASH_RECEIPT_CASH",
      accountId: journalSeedAccount(),
    }));
    expect(result.ok).toBe(false);
    expect(auditLogRows).toHaveLength(0);
  });
});

function journalSeedAccount(): string {
  return JOURNAL_TEST_ACCOUNTS.CASH;
}

describe("getAuditLogList", () => {
  it("scopes results to the company and applies filters", async () => {
    seed();
    await checkoutAction(checkoutFd());
    await writeAuditLog(fakeInventoryPrisma as never, "co-b", OWNER as never, {
      action: "CREATE",
      entityType: "Sale",
      entityId: "other-company-sale",
      description: "Audit perusahaan lain.",
    });

    const all = await getAuditLogList({ companyId: "co-a" });
    const foreign = all.items.filter((row) => row.entityId === "other-company-sale");
    expect(foreign).toHaveLength(0);
    expect(all.items.some((row) => row.entityType === "Sale")).toBe(true);

    const filtered = await getAuditLogList({
      companyId: "co-a",
      action: "CREATE",
      entityType: "Sale",
      q: "Penjualan",
    });
    expect(filtered.items.length).toBeGreaterThan(0);
    expect(
      filtered.items.every(
        (row) => row.action === "CREATE" && row.entityType === "Sale",
      ),
    ).toBe(true);
  });
});
