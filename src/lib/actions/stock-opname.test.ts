import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  cancelOpnameAction,
  createOpnameSessionAction,
  postOpnameAction,
  startOpnameCountingAction,
  submitOpnameForReviewAction,
  updateOpnameCountsAction,
} from "@/lib/actions/stock-opname";
import { adjustStockAction } from "@/lib/actions/inventory";
import { requireActionUser } from "@/lib/auth-guards";
import { ActionError } from "@/lib/errors";
import {
  auditLogRows,
  makeJournalSeed,
  makeProduct,
  makeProductStock,
  makeWarehouse,
  productRows,
  productStockRows,
  resetInventoryRows,
  stockMovementRows,
  stockOpnameLineRows,
  stockOpnameSessionRows,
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
const COUNTER = { ...OWNER, id: "user-counter", role: "INVENTORY_STAFF" as const };

const WH = "55555555-5555-4555-8555-555555555551";
const WH2 = "55555555-5555-4555-8555-555555555552";
const PROD_A = "44444444-4444-4444-8444-444444444444";
const PROD_B = "44444444-4444-4444-8444-444444444445";

function fd(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function seed() {
  const journal = makeJournalSeed("co-a");
  resetInventoryRows({
    userBranchAccesses: [
      { companyId: "co-a", userId: "user-counter", branchId: "branch-pusat" },
    ],
    warehouses: [
      makeWarehouse({ id: WH, companyId: "co-a", code: "D", isDefault: true }),
      makeWarehouse({ id: WH2, companyId: "co-a", code: "L", isDefault: false }),
    ],
    products: [
      makeProduct({
        id: PROD_A,
        companyId: "co-a",
        sku: "A-1",
        stockQuantity: new Prisma.Decimal(10),
      }),
      makeProduct({
        id: PROD_B,
        companyId: "co-a",
        sku: "B-1",
        stockQuantity: new Prisma.Decimal(5),
      }),
      makeProduct({
        id: "44444444-4444-4444-8444-444444444446",
        companyId: "co-a",
        sku: "C-1",
        stockQuantity: new Prisma.Decimal(0),
        isActive: false,
      }),
    ],
    productStocks: [
      makeProductStock({
        id: "ps-a",
        companyId: "co-a",
        productId: PROD_A,
        warehouseId: WH,
        quantity: new Prisma.Decimal(10),
      }),
      makeProductStock({
        id: "ps-b",
        companyId: "co-a",
        productId: PROD_B,
        warehouseId: WH,
        quantity: new Prisma.Decimal(5),
      }),
      // Inactive product with stock in WH2 only — should be excluded from WH count.
      makeProductStock({
        id: "ps-c",
        companyId: "co-a",
        productId: "44444444-4444-4444-8444-444444444446",
        warehouseId: WH2,
        quantity: new Prisma.Decimal(3),
      }),
    ],
    accounts: journal.accounts,
    accountMappings: journal.accountMappings,
  });
}

async function createAndStart() {
  const created = await createOpnameSessionAction(
    undefined,
    fd({ warehouseId: WH, note: "opname rutin" }),
  );
  expect(created.ok).toBe(true);
  const sessionId = (created as { id: string }).id;
  const started = await startOpnameCountingAction(
    undefined,
    fd({ sessionId }),
  );
  expect(started.ok).toBe(true);
  return sessionId;
}

beforeEach(() => {
  requireActionUserMock.mockReset();
  requireActionUserMock.mockResolvedValue(OWNER as never);
});

describe("createOpnameSessionAction", () => {
  it("creates a DRAFT session with audit and no stock change", async () => {
    seed();
    const result = await createOpnameSessionAction(
      undefined,
      fd({ warehouseId: WH }),
    );
    expect(result.ok).toBe(true);
    expect(stockOpnameSessionRows).toHaveLength(1);
    const session = stockOpnameSessionRows[0];
    expect(session.status).toBe("DRAFT");
    expect(session.warehouseId).toBe(WH);
    expect(session.opnameNumber).toMatch(/^OPN-\d{8}-\d{4}$/);
    expect(stockMovementRows).toHaveLength(0);
    expect(
      auditLogRows.some(
        (row) =>
          row.entityType === "StockOpnameSession" && row.action === "CREATE",
      ),
    ).toBe(true);
  });

  it("rejects unknown warehouse", async () => {
    seed();
    const result = await createOpnameSessionAction(
      undefined,
      fd({ warehouseId: "99999999-9999-4999-8999-999999999999" }),
    );
    expect(result.ok).toBe(false);
    expect(stockOpnameSessionRows).toHaveLength(0);
  });
});

describe("startOpnameCountingAction", () => {
  it("snapshots expected quantities and locks the warehouse", async () => {
    seed();
    const sessionId = await createAndStart();

    const session = stockOpnameSessionRows.find((r) => r.id === sessionId);
    expect(session?.status).toBe("COUNTING");
    expect(session?.countingStartedAt).not.toBeNull();

    // Active products (A, B) included; inactive C has no stock in WH → excluded.
    expect(stockOpnameLineRows).toHaveLength(2);
    const lineA = stockOpnameLineRows.find((l) => l.productId === PROD_A);
    const lineB = stockOpnameLineRows.find((l) => l.productId === PROD_B);
    expect(Number(lineA?.expectedQuantity)).toBe(10);
    expect(Number(lineB?.expectedQuantity)).toBe(5);
  });

  it("blocks a second active count on the same warehouse", async () => {
    seed();
    const first = await createAndStart();
    // Second session on same warehouse reaches COUNTING attempt.
    const second = await createOpnameSessionAction(
      undefined,
      fd({ warehouseId: WH }),
    );
    const secondId = (second as { id: string }).id;
    const start = await startOpnameCountingAction(
      undefined,
      fd({ sessionId: secondId }),
    );
    expect(start.ok).toBe(false);
    expect(
      stockOpnameSessionRows.find((r) => r.id === secondId)?.status,
    ).toBe("DRAFT");
    expect(first).toBeTruthy();
  });
});

describe("counting → review → posting", () => {
  it("saves counts, rejects incomplete submit, posts variances", async () => {
    seed();
    const sessionId = await createAndStart();
    const lines = [...stockOpnameLineRows];
    const lineA = lines.find((l) => l.productId === PROD_A)!;
    const lineB = lines.find((l) => l.productId === PROD_B)!;

    // Only count product A → submit must fail.
    const partial = await updateOpnameCountsAction(
      undefined,
      fd({
        sessionId,
        counts: JSON.stringify([
          { lineId: lineA.id, countedQuantity: 8 },
        ]),
      }),
    );
    expect(partial.ok).toBe(true);

    const earlySubmit = await submitOpnameForReviewAction(
      undefined,
      fd({ sessionId }),
    );
    expect(earlySubmit.ok).toBe(false);
    expect(
      stockOpnameSessionRows.find((r) => r.id === sessionId)?.status,
    ).toBe("COUNTING");

    // Count B with zero variance.
    await updateOpnameCountsAction(
      undefined,
      fd({
        sessionId,
        counts: JSON.stringify([
          { lineId: lineB.id, countedQuantity: 5 },
        ]),
      }),
    );

    const submit = await submitOpnameForReviewAction(
      undefined,
      fd({ sessionId }),
    );
    expect(submit.ok).toBe(true);
    expect(
      stockOpnameSessionRows.find((r) => r.id === sessionId)?.status,
    ).toBe("REVIEW");

    const post = await postOpnameAction(undefined, fd({ sessionId }));
    expect(post.ok).toBe(true);

    const session = stockOpnameSessionRows.find((r) => r.id === sessionId);
    expect(session?.status).toBe("POSTED");
    expect(session?.postedById).toBe(OWNER.id);

    // Product A: 10 → 8 (delta -2). Product B unchanged.
    const productA = productRows.find((p) => p.id === PROD_A);
    expect(Number(productA?.stockQuantity)).toBe(8);
    const stockA = productStockRows.find(
      (s) => s.productId === PROD_A && s.warehouseId === WH,
    );
    expect(Number(stockA?.quantity)).toBe(8);

    const movements = stockMovementRows.filter(
      (m) => m.referenceType === "STOCK_OPNAME" && m.referenceId === sessionId,
    );
    expect(movements).toHaveLength(1);
    expect(movements[0].movementType).toBe("ADJUSTMENT");
    expect(Number(movements[0].quantityDelta)).toBe(-2);
    expect(movements[0].warehouseId).toBe(WH);

    // Duplicate posting rejected.
    const repost = await postOpnameAction(undefined, fd({ sessionId }));
    expect(repost.ok).toBe(false);
    expect(Number(productRows.find((p) => p.id === PROD_A)?.stockQuantity)).toBe(8);
  });

  it("posts the absolute counted quantity even if stock drifted", async () => {
    seed();
    const sessionId = await createAndStart();
    const lines = [...stockOpnameLineRows];
    const lineA = lines.find((l) => l.productId === PROD_A)!;
    const lineB = lines.find((l) => l.productId === PROD_B)!;

    // Simulate drift after the COUNTING snapshot: expected was 10, but the
    // warehouse balance is now 12 (e.g. an out-of-band correction).
    const drifted = productStockRows.find(
      (s) => s.productId === PROD_A && s.warehouseId === WH,
    )!;
    drifted.quantity = new Prisma.Decimal(12);
    const productA = productRows.find((p) => p.id === PROD_A)!;
    productA.stockQuantity = new Prisma.Decimal(12);

    await updateOpnameCountsAction(
      undefined,
      fd({
        sessionId,
        counts: JSON.stringify([
          { lineId: lineA.id, countedQuantity: 8 },
          { lineId: lineB.id, countedQuantity: 5 },
        ]),
      }),
    );
    await submitOpnameForReviewAction(undefined, fd({ sessionId }));
    const post = await postOpnameAction(undefined, fd({ sessionId }));
    expect(post.ok).toBe(true);

    // Final quantity = physical count (8), adjustment = 8 - 12 = -4, not -2.
    expect(Number(drifted.quantity)).toBe(8);
    expect(Number(productA.stockQuantity)).toBe(8);
    const movement = stockMovementRows.find(
      (m) => m.referenceType === "STOCK_OPNAME" && m.referenceId === sessionId,
    )!;
    expect(Number(movement.quantityDelta)).toBe(-4);
    expect(Number(movement.previousQuantity)).toBe(12);
    expect(Number(movement.newQuantity)).toBe(8);
  });

  it("posts a zero physical count correctly", async () => {
    seed();
    const sessionId = await createAndStart();
    const lines = [...stockOpnameLineRows];
    const lineA = lines.find((l) => l.productId === PROD_A)!;
    const lineB = lines.find((l) => l.productId === PROD_B)!;

    await updateOpnameCountsAction(
      undefined,
      fd({
        sessionId,
        counts: JSON.stringify([
          { lineId: lineA.id, countedQuantity: 0 },
          { lineId: lineB.id, countedQuantity: 5 },
        ]),
      }),
    );
    await submitOpnameForReviewAction(undefined, fd({ sessionId }));
    const post = await postOpnameAction(undefined, fd({ sessionId }));
    expect(post.ok).toBe(true);

    const stockA = productStockRows.find(
      (s) => s.productId === PROD_A && s.warehouseId === WH,
    )!;
    expect(Number(stockA.quantity)).toBe(0);
    expect(
      Number(productRows.find((p) => p.id === PROD_A)?.stockQuantity),
    ).toBe(0);
    const movement = stockMovementRows.find(
      (m) =>
        m.referenceType === "STOCK_OPNAME" &&
        m.referenceId === sessionId &&
        m.productId === PROD_A,
    )!;
    expect(Number(movement.quantityDelta)).toBe(-10);
  });

  it("rejects posting while counts are missing", async () => {
    seed();
    const sessionId = await createAndStart();
    // Force status to REVIEW without counts (simulating legacy state).
    const session = stockOpnameSessionRows.find((r) => r.id === sessionId)!;
    session.status = "REVIEW";
    const post = await postOpnameAction(undefined, fd({ sessionId }));
    expect(post.ok).toBe(false);
  });
});

describe("warehouse movement lock", () => {
  it("rejects stock adjustments while COUNTING, allows after POSTED", async () => {
    seed();
    const sessionId = await createAndStart();
    const lines = [...stockOpnameLineRows];
    for (const line of lines) {
      await updateOpnameCountsAction(
        undefined,
        fd({
          sessionId,
          counts: JSON.stringify([
            { lineId: line.id, countedQuantity: Number(line.expectedQuantity) },
          ]),
        }),
      );
    }
    await submitOpnameForReviewAction(undefined, fd({ sessionId }));

    const blocked = await adjustStockAction(
      undefined,
      fd({
        productId: PROD_A,
        warehouseId: WH,
        movementType: "STOCK_IN",
        quantity: "1",
        reason: "test during count",
      }),
    );
    expect(blocked.ok).toBe(false);
    expect((blocked as { error: string }).error).toContain("stock opname");

    // Other warehouse is NOT locked.
    const other = await adjustStockAction(
      undefined,
      fd({
        productId: PROD_A,
        warehouseId: WH2,
        movementType: "STOCK_IN",
        quantity: "1",
        reason: "test other warehouse",
      }),
    );
    expect(other.ok).toBe(true);

    await postOpnameAction(undefined, fd({ sessionId }));
    const after = await adjustStockAction(
      undefined,
      fd({
        productId: PROD_A,
        warehouseId: WH,
        movementType: "STOCK_IN",
        quantity: "1",
        reason: "test after post",
      }),
    );
    expect(after.ok).toBe(true);
  });

  it("cancel releases the lock without changing stock", async () => {
    seed();
    const sessionId = await createAndStart();
    const before = Number(
      productStockRows.find((s) => s.productId === PROD_A)?.quantity,
    );

    const cancel = await cancelOpnameAction(undefined, fd({ sessionId }));
    expect(cancel.ok).toBe(true);
    expect(
      stockOpnameSessionRows.find((r) => r.id === sessionId)?.status,
    ).toBe("CANCELLED");

    const after = Number(
      productStockRows.find((s) => s.productId === PROD_A)?.quantity,
    );
    expect(after).toBe(before);

    const adjust = await adjustStockAction(
      undefined,
      fd({
        productId: PROD_A,
        warehouseId: WH,
        movementType: "STOCK_IN",
        quantity: "1",
        reason: "after cancel",
      }),
    );
    expect(adjust.ok).toBe(true);
  });
});

describe("RBAC", () => {
  it("denies users without inventory.opname permission", async () => {
    seed();
    requireActionUserMock.mockRejectedValue(
      new ActionError("Anda tidak memiliki izin.", "FORBIDDEN"),
    );
    const result = await createOpnameSessionAction(
      undefined,
      fd({ warehouseId: WH }),
    );
    expect(result.ok).toBe(false);
    expect(stockOpnameSessionRows).toHaveLength(0);
  });

  it("post requires inventory.opname.post (OWNER/MANAGER only)", async () => {
    seed();
    requireActionUserMock.mockResolvedValue(COUNTER as never);
    const result = await postOpnameAction(
      undefined,
      fd({ sessionId: "opn-x" }),
    );
    // INVENTORY_STAFF lacks inventory.opname.post → guard rejects before lookup.
    expect(result.ok).toBe(false);
    expect(requireActionUserMock).toHaveBeenCalledWith("inventory.opname.post");
  });
});
