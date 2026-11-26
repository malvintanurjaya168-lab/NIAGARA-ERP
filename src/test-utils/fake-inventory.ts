/**
 * Minimal in-memory fake of the Prisma delegates used by inventory/sales
 * stock write-path tests: product, productStock, warehouse, stockMovement,
 * sale, and category. Supports the subset of query shapes those actions use.
 */

import { Prisma } from "@/generated/prisma/client";
import {
  fakePartnerPrisma,
  partnerRows,
} from "@/test-utils/fake-partners";
import {
  fakeWarehousePrisma,
  makeWarehouse,
  resetWarehouseRows,
  warehouseRows,
  type FakeWarehouseRow,
} from "@/test-utils/fake-warehouses";

export interface FakeProductRow {
  id: string;
  companyId: string;
  categoryId: string | null;
  sku: string;
  name: string;
  unit: string;
  purchasePrice: Prisma.Decimal;
  sellingPrice: Prisma.Decimal;
  stockQuantity: Prisma.Decimal;
  minimumStock: Prisma.Decimal;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeProductStockRow {
  id: string;
  companyId: string;
  productId: string;
  warehouseId: string;
  quantity: Prisma.Decimal;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeStockMovementRow {
  id: string;
  companyId: string;
  productId: string;
  movementType: string;
  quantityDelta: Prisma.Decimal;
  previousQuantity: Prisma.Decimal;
  newQuantity: Prisma.Decimal;
  reason: string;
  referenceType: string | null;
  referenceId: string | null;
  warehouseId: string | null;
  transferId: string | null;
  createdById: string;
  createdAt: Date;
}

export interface FakeStockTransferRow {
  id: string;
  companyId: string;
  transferNumber: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  status: string;
  note: string | null;
  createdById: string;
  completedAt: Date | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeProductUnitRow {
  id: string;
  companyId: string;
  productId: string;
  unit: string;
  conversionFactor: Prisma.Decimal;
  sellingPriceOverride: Prisma.Decimal | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeStockTransferItemRow {
  id: string;
  companyId: string;
  transferId: string;
  productId: string;
  quantity: Prisma.Decimal;
  unitSnapshot?: string | null;
  enteredQuantity?: Prisma.Decimal | null;
  createdAt: Date;
}

export interface FakePurchaseRow {
  id: string;
  companyId: string;
  purchaseNumber: string;
  supplierId: string;
  warehouseId: string;
  status: string;
  note: string | null;
  expectedAt: Date | null;
  orderedAt: Date | null;
  receivedAt: Date | null;
  cancelledAt: Date | null;
  createdById: string;
  totalAmount: Prisma.Decimal;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakePurchaseItemRow {
  id: string;
  companyId: string;
  purchaseId: string;
  productId: string;
  enteredQuantity: Prisma.Decimal;
  unitSnapshot: string;
  conversionFactorSnapshot: Prisma.Decimal;
  baseQuantity: Prisma.Decimal;
  purchasePrice: Prisma.Decimal;
  baseUnitPrice: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
  receivedBaseQuantity: Prisma.Decimal;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakePurchaseReceiptRow {
  id: string;
  companyId: string;
  purchaseId: string;
  receiptNumber: string;
  receivedAt: Date;
  receivedById: string;
  note: string | null;
  clientRequestId: string | null;
  createdAt: Date;
}

export interface FakePurchaseReceiptItemRow {
  id: string;
  companyId: string;
  receiptId: string;
  purchaseId: string;
  purchaseItemId: string;
  enteredQuantity: Prisma.Decimal;
  unitSnapshot: string;
  conversionFactorSnapshot: Prisma.Decimal;
  baseQuantity: Prisma.Decimal;
  createdAt: Date;
}

export interface FakeSaleItemRow {
  id?: string;
  productId: string;
  quantity: Prisma.Decimal;
  baseQuantity?: Prisma.Decimal;
  conversionFactorSnapshot?: Prisma.Decimal;
  unitSnapshot?: string;
  sellingPriceSnapshot?: Prisma.Decimal;
  purchaseCostSnapshot?: Prisma.Decimal;
  costAmount?: Prisma.Decimal | null;
  subtotal?: Prisma.Decimal;
}

export interface FakeCostLayerRow {
  id: string;
  companyId: string;
  productId: string;
  sourceType: string;
  sourceId: string;
  quantityIn: Prisma.Decimal;
  quantityRemaining: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  receivedAt: Date;
  createdAt: Date;
}

export interface FakeCostConsumptionRow {
  id: string;
  companyId: string;
  productId: string;
  layerId: string;
  saleId: string | null;
  saleItemId: string | null;
  referenceType: string;
  referenceId: string;
  quantity: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  costAmount: Prisma.Decimal;
  reversesConsumptionId: string | null;
  createdAt: Date;
}

export interface FakeCostBalanceRow {
  companyId: string;
  productId: string;
  averageUnitCost: Prisma.Decimal;
  totalQuantity: Prisma.Decimal;
  totalValue: Prisma.Decimal;
  updatedAt: Date;
}

export interface FakeSaleRow {
  id: string;
  companyId: string;
  transactionNumber: string;
  cashierId: string;
  paymentMethod: string;
  status: string;
  totalAmount: Prisma.Decimal;
  clientRequestId: string | null;
  warehouseId: string | null;
  voidedAt: Date | null;
  voidedById: string | null;
  voidReason: string | null;
  soldAt?: Date;
  items: FakeSaleItemRow[];
  createdAt: Date;
}

type Where = Record<string, unknown>;

export const productRows: FakeProductRow[] = [];
export const productUnitRows: FakeProductUnitRow[] = [];
export const productStockRows: FakeProductStockRow[] = [];
export const stockMovementRows: FakeStockMovementRow[] = [];
export const saleRows: FakeSaleRow[] = [];
export const stockTransferRows: FakeStockTransferRow[] = [];
export const stockTransferItemRows: FakeStockTransferItemRow[] = [];
export const purchaseRows: FakePurchaseRow[] = [];
export const purchaseItemRows: FakePurchaseItemRow[] = [];
export const purchaseReceiptRows: FakePurchaseReceiptRow[] = [];
export const purchaseReceiptItemRows: FakePurchaseReceiptItemRow[] = [];
export const costLayerRows: FakeCostLayerRow[] = [];
export const costConsumptionRows: FakeCostConsumptionRow[] = [];
export const costBalanceRows: FakeCostBalanceRow[] = [];

let fakeCostingMethod = "LAST_COST";
let fakeCostingActivatedAt: Date | null = null;

let idCounter = 0;

export function resetInventoryRows({
  products = [],
  productUnits = [],
  productStocks = [],
  warehouses = [],
  sales = [],
  transfers = [],
  transferItems = [],
  purchases = [],
  purchaseItems = [],
  purchaseReceipts = [],
  purchaseReceiptItems = [],
  costLayers = [],
  costConsumptions = [],
  costBalances = [],
  costingMethod = "LAST_COST",
}: {
  products?: FakeProductRow[];
  productUnits?: FakeProductUnitRow[];
  productStocks?: FakeProductStockRow[];
  warehouses?: FakeWarehouseRow[];
  sales?: FakeSaleRow[];
  transfers?: FakeStockTransferRow[];
  transferItems?: FakeStockTransferItemRow[];
  purchases?: FakePurchaseRow[];
  purchaseItems?: FakePurchaseItemRow[];
  purchaseReceipts?: FakePurchaseReceiptRow[];
  purchaseReceiptItems?: FakePurchaseReceiptItemRow[];
  costLayers?: FakeCostLayerRow[];
  costConsumptions?: FakeCostConsumptionRow[];
  costBalances?: FakeCostBalanceRow[];
  costingMethod?: string;
} = {}) {
  productRows.length = 0;
  productUnitRows.length = 0;
  productStockRows.length = 0;
  stockMovementRows.length = 0;
  saleRows.length = 0;
  stockTransferRows.length = 0;
  stockTransferItemRows.length = 0;
  purchaseRows.length = 0;
  purchaseItemRows.length = 0;
  purchaseReceiptRows.length = 0;
  purchaseReceiptItemRows.length = 0;
  costLayerRows.length = 0;
  costConsumptionRows.length = 0;
  costBalanceRows.length = 0;
  fakeCostingMethod = costingMethod;
  fakeCostingActivatedAt = costingMethod === "LAST_COST" ? null : new Date();
  productRows.push(...products);
  productUnitRows.push(...productUnits);
  productStockRows.push(...productStocks);
  resetWarehouseRows(warehouses);
  saleRows.push(...sales);
  stockTransferRows.push(...transfers);
  stockTransferItemRows.push(...transferItems);
  purchaseRows.push(...purchases);
  purchaseItemRows.push(...purchaseItems);
  purchaseReceiptRows.push(...purchaseReceipts);
  purchaseReceiptItemRows.push(...purchaseReceiptItems);
  costLayerRows.push(...costLayers);
  costConsumptionRows.push(...costConsumptions);
  costBalanceRows.push(...costBalances);
  partnerRows.length = 0;
  idCounter = 0;
}

export { makeWarehouse, warehouseRows };
export type { FakeWarehouseRow };

export function makeProduct(
  overrides: Partial<FakeProductRow> & { id: string; companyId: string },
): FakeProductRow {
  const now = new Date("2026-01-01T00:00:00Z");
  return {
    categoryId: null,
    sku: overrides.id,
    name: `Produk ${overrides.id}`,
    unit: "pcs",
    purchasePrice: new Prisma.Decimal(1000),
    sellingPrice: new Prisma.Decimal(1500),
    stockQuantity: new Prisma.Decimal(0),
    minimumStock: new Prisma.Decimal(0),
    isActive: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function makeProductStock(
  overrides: Partial<FakeProductStockRow> & {
    id: string;
    companyId: string;
    productId: string;
    warehouseId: string;
  },
): FakeProductStockRow {
  const now = new Date("2026-01-01T00:00:00Z");
  return {
    quantity: new Prisma.Decimal(0),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function makeStockTransfer(
  overrides: Partial<FakeStockTransferRow> & {
    id: string;
    companyId: string;
    transferNumber: string;
    fromWarehouseId: string;
    toWarehouseId: string;
  },
): FakeStockTransferRow {
  const now = new Date("2026-01-01T00:00:00Z");
  return {
    status: "DRAFT",
    note: null,
    createdById: "user-1",
    completedAt: null,
    cancelledAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function makeProductUnit(
  overrides: Partial<FakeProductUnitRow> & {
    id: string;
    companyId: string;
    productId: string;
  },
): FakeProductUnitRow {
  const now = new Date("2026-01-01T00:00:00Z");
  return {
    unit: "pak",
    conversionFactor: new Prisma.Decimal(6),
    sellingPriceOverride: null,
    isActive: true,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function makeStockTransferItem(
  overrides: Partial<FakeStockTransferItemRow> & {
    id: string;
    companyId: string;
    transferId: string;
    productId: string;
  },
): FakeStockTransferItemRow {
  return {
    quantity: new Prisma.Decimal(1),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

export function makePurchase(
  overrides: Partial<FakePurchaseRow> & {
    id: string;
    companyId: string;
    purchaseNumber: string;
    supplierId: string;
    warehouseId: string;
  },
): FakePurchaseRow {
  const now = new Date("2026-01-01T00:00:00Z");
  return {
    status: "DRAFT",
    note: null,
    expectedAt: null,
    orderedAt: null,
    receivedAt: null,
    cancelledAt: null,
    createdById: "user-1",
    totalAmount: new Prisma.Decimal(0),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function makePurchaseItem(
  overrides: Partial<FakePurchaseItemRow> & {
    id: string;
    companyId: string;
    purchaseId: string;
    productId: string;
  },
): FakePurchaseItemRow {
  const now = new Date("2026-01-01T00:00:00Z");
  return {
    enteredQuantity: new Prisma.Decimal(1),
    unitSnapshot: "pcs",
    conversionFactorSnapshot: new Prisma.Decimal(1),
    baseQuantity: new Prisma.Decimal(1),
    purchasePrice: new Prisma.Decimal(1000),
    baseUnitPrice: new Prisma.Decimal(1000),
    lineTotal: new Prisma.Decimal(1000),
    receivedBaseQuantity: new Prisma.Decimal(0),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function makePurchaseReceipt(
  overrides: Partial<FakePurchaseReceiptRow> & {
    id: string;
    companyId: string;
    purchaseId: string;
    receiptNumber: string;
  },
): FakePurchaseReceiptRow {
  return {
    receivedAt: new Date("2026-01-01T00:00:00Z"),
    receivedById: "user-1",
    note: null,
    clientRequestId: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

export function makePurchaseReceiptItem(
  overrides: Partial<FakePurchaseReceiptItemRow> & {
    id: string;
    companyId: string;
    receiptId: string;
    purchaseId: string;
    purchaseItemId: string;
  },
): FakePurchaseReceiptItemRow {
  return {
    enteredQuantity: new Prisma.Decimal(1),
    unitSnapshot: "pcs",
    conversionFactorSnapshot: new Prisma.Decimal(1),
    baseQuantity: new Prisma.Decimal(1),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

function compareValues(value: unknown, operand: unknown): number {
  if (value instanceof Date && operand instanceof Date) {
    return value.getTime() - operand.getTime();
  }
  const a = value instanceof Prisma.Decimal ? value : new Prisma.Decimal(String(value ?? 0));
  const b = operand instanceof Prisma.Decimal ? operand : new Prisma.Decimal(String(operand ?? 0));
  return a.comparedTo(b);
}

function matchesCondition(value: unknown, condition: unknown): boolean {
  if (
    value instanceof Prisma.Decimal &&
    condition instanceof Prisma.Decimal
  ) {
    return value.equals(condition);
  }
  if (condition !== null && typeof condition === "object") {
    const cond = condition as Record<string, unknown>;
    if ("startsWith" in cond) {
      return String(value ?? "").startsWith(String(cond.startsWith ?? ""));
    }
    if (value instanceof Date) {
      const time = value.getTime();
      if ("gte" in cond && time < (cond.gte as Date).getTime()) return false;
      if ("gt" in cond && time <= (cond.gt as Date).getTime()) return false;
      if ("lt" in cond && time >= (cond.lt as Date).getTime()) return false;
      if ("lte" in cond && time > (cond.lte as Date).getTime()) return false;
      return true;
    }
    if ("contains" in cond) {
      return String(value ?? "")
        .toLowerCase()
        .includes(String(cond.contains ?? "").toLowerCase());
    }
    if ("in" in cond && Array.isArray(cond.in)) return cond.in.includes(value);
    if ("equals" in cond) return value === cond.equals;
    if ("gt" in cond) return compareValues(value, cond.gt) > 0;
    if ("gte" in cond) return compareValues(value, cond.gte) >= 0;
    if ("lt" in cond) return compareValues(value, cond.lt) < 0;
    if ("lte" in cond) return compareValues(value, cond.lte) <= 0;
    if ("increment" in cond || "decrement" in cond) return true;
    return false;
  }
  return value === condition;
}

function matchWhere<T extends Record<string, unknown>>(
  row: T,
  where: Where | undefined,
): boolean {
  if (!where) return true;
  for (const [key, condition] of Object.entries(where)) {
    if (key === "OR" && Array.isArray(condition)) {
      if (!condition.some((sub) => matchWhere(row, sub as Where))) return false;
      continue;
    }
    if (key === "AND" && Array.isArray(condition)) {
      if (!condition.every((sub) => matchWhere(row, sub as Where))) return false;
      continue;
    }
    if (key === "NOT") {
      if (matchWhere(row, condition as Where)) return false;
      continue;
    }
    if (!matchesCondition(row[key], condition)) return false;
  }
  return true;
}

function applyNumericUpdate(
  row: { [key: string]: unknown },
  field: string,
  data: unknown,
) {
  const update = (data as Record<string, unknown>)?.[field] as
    | { increment?: Prisma.Decimal; decrement?: Prisma.Decimal }
    | Prisma.Decimal
    | undefined;
  if (update === undefined) return;
  const current = row[field] as Prisma.Decimal;
  if (update instanceof Prisma.Decimal) {
    row[field] = update;
  } else if (typeof update === "object" && update !== null) {
    if (update.increment !== undefined) {
      row[field] = current.add(update.increment);
    }
    if (update.decrement !== undefined) {
      row[field] = current.sub(update.decrement);
    }
  }
}

interface Delegate {
  findFirst(args?: { where?: Where; orderBy?: unknown; select?: unknown }): Promise<unknown>;
  findMany(args?: { where?: Where; orderBy?: unknown; select?: unknown }): Promise<unknown[]>;
  findUnique(args?: { where?: Where; select?: unknown }): Promise<unknown>;
  count(args?: { where?: Where }): Promise<number>;
  create(args: { data: Record<string, unknown>; select?: unknown }): Promise<unknown>;
  update(args: { where?: Where; data: Record<string, unknown> }): Promise<unknown>;
  updateMany(args: { where?: Where; data: Record<string, unknown> }): Promise<{ count: number }>;
}

function makeRowsDelegate<T extends { id: string }>(
  rows: T[],
  defaults: () => Omit<T, "id">,
): Delegate {
  return {
    async findFirst(args: { where?: Where } = {}) {
      return rows.find((row) => matchWhere(row as never, args.where)) ?? null;
    },
    async findMany(args: { where?: Where } = {}) {
      return rows.filter((row) => matchWhere(row as never, args.where));
    },
    async findUnique(args: { where?: Where } = {}) {
      return rows.find((row) => matchWhere(row as never, args.where)) ?? null;
    },
    async count(args: { where?: Where } = {}) {
      return rows.filter((row) => matchWhere(row as never, args.where)).length;
    },
    async create(args: { data: Record<string, unknown> }) {
      const row = { id: `row-${++idCounter}`, ...defaults(), ...args.data } as T;
      rows.push(row);
      return row;
    },
    async update(args: { where?: Where; data: Record<string, unknown> }) {
      const row = rows.find((candidate) =>
        matchWhere(candidate as never, args.where),
      );
      if (!row) {
        const error = new Error("Record to update not found.") as Error & {
          code?: string;
        };
        error.code = "P2025";
        throw error;
      }
      Object.assign(row, args.data);
      return row;
    },
    async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
      const matched = rows.filter((row) => matchWhere(row as never, args.where));
      for (const row of matched) {
        for (const [field, value] of Object.entries(args.data)) {
          const current = (row as Record<string, unknown>)[field];
          const isNumericUpdate =
            current instanceof Prisma.Decimal ||
            (value !== null &&
              typeof value === "object" &&
              ("increment" in value || "decrement" in value));
          if (isNumericUpdate) {
            applyNumericUpdate(row as never, field, { [field]: value });
          } else {
            (row as Record<string, unknown>)[field] = value;
          }
        }
      }
      return { count: matched.length };
    },
  };
}

/** Units belonging to a product (mimics the productUnits relation). */
function unitsOf(product: FakeProductRow) {
  return productUnitRows.filter(
    (unit) => unit.productId === product.id && unit.companyId === product.companyId,
  );
}

function decorateProduct<T>(row: T): T {
  const product = row as FakeProductRow;
  const saleItemCount = saleRows
    .filter((sale) => sale.companyId === product.companyId)
    .reduce(
      (sum, sale) =>
        sum + sale.items.filter((item) => item.productId === product.id).length,
      0,
    );
  const movementCount = stockMovementRows.filter(
    (movement) =>
      movement.productId === product.id && movement.companyId === product.companyId,
  ).length;
  return {
    ...product,
    productUnits: unitsOf(product),
    productStocks: productStockRows.filter(
      (stock) =>
        stock.productId === product.id && stock.companyId === product.companyId,
    ),
    _count: { saleItems: saleItemCount, stockMovements: movementCount },
  } as T;
}

const baseProductDelegate = makeRowsDelegate(productRows, () => ({
  companyId: "",
  categoryId: null,
  sku: "",
  name: "",
  unit: "pcs",
  purchasePrice: new Prisma.Decimal(0),
  sellingPrice: new Prisma.Decimal(0),
  stockQuantity: new Prisma.Decimal(0),
  minimumStock: new Prisma.Decimal(0),
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
}));

const productDelegate: Delegate = {
  async findFirst(args: { where?: Where } = {}) {
    const row = await baseProductDelegate.findFirst(args);
    return row ? decorateProduct(row) : null;
  },
  async findMany(args: { where?: Where } = {}) {
    const rows = await baseProductDelegate.findMany(args);
    return rows.map((row) => decorateProduct(row));
  },
  async findUnique(args: { where?: Where } = {}) {
    const row = await baseProductDelegate.findUnique(args);
    return row ? decorateProduct(row) : null;
  },
  async count(args: { where?: Where } = {}) {
    return baseProductDelegate.count(args);
  },
  async create(args: { data: Record<string, unknown> }) {
    const row = await baseProductDelegate.create(args);
    return decorateProduct(row);
  },
  async update(args: { where?: Where; data: Record<string, unknown> }) {
    const row = await baseProductDelegate.update(args);
    return decorateProduct(row);
  },
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    return baseProductDelegate.updateMany(args);
  },
};

const productUnitDelegate = makeRowsDelegate(productUnitRows, () => ({
  companyId: "",
  productId: "",
  unit: "",
  conversionFactor: new Prisma.Decimal(1),
  sellingPriceOverride: null,
  isActive: true,
  sortOrder: 0,
  createdAt: new Date(),
  updatedAt: new Date(),
}));

const productStockDelegate = makeRowsDelegate(
  productStockRows,
  () => ({
    companyId: "",
    productId: "",
    warehouseId: "",
    quantity: new Prisma.Decimal(0),
    createdAt: new Date(),
    updatedAt: new Date(),
  }),
);

const stockMovementDelegate = makeRowsDelegate(
  stockMovementRows,
  () => ({
    companyId: "",
    productId: "",
    movementType: "ADJUSTMENT",
    quantityDelta: new Prisma.Decimal(0),
    previousQuantity: new Prisma.Decimal(0),
    newQuantity: new Prisma.Decimal(0),
    reason: "",
    referenceType: null,
    referenceId: null,
    warehouseId: null,
    transferId: null,
    createdById: "",
    createdAt: new Date(),
  }),
);

const saleDelegate = {
  async findFirst(args: { where?: Where } = {}) {
    const row = saleRows.find((candidate) =>
      matchWhere(candidate as never, args.where),
    );
    return row
      ? {
          ...row,
          soldAt: row.soldAt ?? row.createdAt,
          items: row.items.map((item) => {
            const product = productRows.find(
              (candidate) =>
                candidate.id === item.productId &&
                candidate.companyId === row.companyId,
            );
            return {
              ...item,
              baseQuantity: item.baseQuantity ?? item.quantity,
              conversionFactorSnapshot:
                item.conversionFactorSnapshot ?? new Prisma.Decimal(1),
              product: { unit: product?.unit ?? "pcs" },
            };
          }),
          _count: { items: row.items.length },
          cashier: { fullName: `Kasir ${row.cashierId}` },
          voidedBy: row.voidedById ? { fullName: `User ${row.voidedById}` } : null,
          warehouse: row.warehouseId
            ? (() => {
                const wh = warehouseRows.find(
                  (w) => w.id === row.warehouseId && w.companyId === row.companyId,
                );
                return wh ? { name: wh.name, code: wh.code } : null;
              })()
            : null,
          company: {
            name: "Perusahaan Uji",
            address: null,
            phone: null,
            contactEmail: null,
          },
        }
      : null;
  },
  async findMany(args: { where?: Where } = {}) {
    return saleRows.filter((row) => matchWhere(row as never, args.where));
  },
  async create(args: {
    data: Record<string, unknown>;
    select?: unknown;
  }) {
    const { items, ...rest } = args.data;
    const nestedItems =
      (items as { create?: Record<string, unknown>[] } | undefined)?.create ??
      [];
    const saleId = `sale-${++idCounter}`;
    const row: FakeSaleRow = {
      id: saleId,
      companyId: "",
      transactionNumber: "",
      cashierId: "",
      paymentMethod: "CASH",
      status: "COMPLETED",
      totalAmount: new Prisma.Decimal(0),
      clientRequestId: null,
      warehouseId: null,
      voidedAt: null,
      voidedById: null,
      voidReason: null,
      createdAt: new Date(),
      ...rest,
      items: nestedItems.map((item, index) => ({
        id: `saleitem-${saleId}-${index}`,
        productId: String(item.productId),
        quantity: item.quantity as Prisma.Decimal,
        baseQuantity:
          (item.baseQuantity as Prisma.Decimal | undefined) ??
          (item.quantity as Prisma.Decimal),
        conversionFactorSnapshot:
          (item.conversionFactorSnapshot as Prisma.Decimal | undefined) ??
          new Prisma.Decimal(1),
        unitSnapshot: item.unitSnapshot as string | undefined,
        sellingPriceSnapshot:
          (item.sellingPriceSnapshot as Prisma.Decimal | undefined) ??
          new Prisma.Decimal(0),
        purchaseCostSnapshot:
          (item.purchaseCostSnapshot as Prisma.Decimal | undefined) ??
          new Prisma.Decimal(0),
        costAmount:
          (item.costAmount as Prisma.Decimal | null | undefined) ?? null,
        subtotal:
          (item.subtotal as Prisma.Decimal | undefined) ??
          new Prisma.Decimal(0),
      })),
    } as FakeSaleRow;
    saleRows.push(row);
    return {
      id: row.id,
      transactionNumber: row.transactionNumber,
      items: row.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        unitSnapshot: item.unitSnapshot,
      })),
    };
  },
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    const matched = saleRows.filter((row) => matchWhere(row as never, args.where));
    for (const row of matched) {
      Object.assign(row, args.data);
    }
    return { count: matched.length };
  },
};

function transferItemsOf(transferId: string, companyId: string) {
  return stockTransferItemRows
    .filter(
      (item) => item.transferId === transferId && item.companyId === companyId,
    )
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((item) => {
      const product = productRows.find(
        (candidate) =>
          candidate.id === item.productId && candidate.companyId === companyId,
      );
      return {
        ...item,
        product: product
          ? { name: product.name, sku: product.sku, unit: product.unit }
          : null,
      };
    });
}

function decorateTransfer(row: FakeStockTransferRow) {
  const fromWarehouse = warehouseRows.find(
    (candidate) =>
      candidate.id === row.fromWarehouseId && candidate.companyId === row.companyId,
  );
  const toWarehouse = warehouseRows.find(
    (candidate) =>
      candidate.id === row.toWarehouseId && candidate.companyId === row.companyId,
  );
  return {
    ...row,
    fromWarehouse: fromWarehouse ?? null,
    toWarehouse: toWarehouse ?? null,
    createdBy: { fullName: `User ${row.createdById}` },
    items: transferItemsOf(row.id, row.companyId),
    _count: {
      items: stockTransferItemRows.filter(
        (item) => item.transferId === row.id && item.companyId === row.companyId,
      ).length,
    },
  };
}

function applyTransferOrderBy(
  rows: FakeStockTransferRow[],
  orderBy: unknown,
): FakeStockTransferRow[] {
  const clauses = Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [];
  if (clauses.length === 0) return rows;
  return [...rows].sort((a, b) => {
    for (const clause of clauses as Record<string, string>[]) {
      const [field, direction] = Object.entries(clause)[0] ?? [];
      if (!field) continue;
      const av = a[field as keyof FakeStockTransferRow];
      const bv = b[field as keyof FakeStockTransferRow];
      let cmp: number;
      if (av instanceof Date && bv instanceof Date) {
        cmp = av.getTime() - bv.getTime();
      } else {
        cmp = String(av ?? "").localeCompare(String(bv ?? ""));
      }
      if (cmp !== 0) return direction === "desc" ? -cmp : cmp;
    }
    return 0;
  });
}

const stockTransferDelegate = {
  async findFirst(args: { where?: Where; orderBy?: unknown } = {}) {
    const matched = stockTransferRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    const ordered = applyTransferOrderBy(matched, args.orderBy);
    const row = ordered[0];
    return row ? decorateTransfer(row) : null;
  },
  async findMany(
    args: {
      where?: Where;
      orderBy?: unknown;
      skip?: number;
      take?: number;
    } = {},
  ) {
    const matched = stockTransferRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    const ordered = applyTransferOrderBy(matched, args.orderBy);
    const sliced = ordered.slice(
      args.skip ?? 0,
      (args.skip ?? 0) + (args.take ?? ordered.length),
    );
    return sliced.map(decorateTransfer);
  },
  async count(args: { where?: Where } = {}) {
    return stockTransferRows.filter((row) =>
      matchWhere(row as never, args.where),
    ).length;
  },
  async create(args: {
    data: Record<string, unknown> & {
      items?: { create?: Record<string, unknown>[] };
    };
  }) {
    const now = new Date();
    const { items, ...rest } = args.data;
    const row: FakeStockTransferRow = {
      id: `transfer-${++idCounter}`,
      companyId: "",
      transferNumber: "",
      fromWarehouseId: "",
      toWarehouseId: "",
      status: "DRAFT",
      note: null,
      createdById: "",
      completedAt: null,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now,
      ...rest,
    } as FakeStockTransferRow;
    stockTransferRows.push(row);
    for (const item of items?.create ?? []) {
      stockTransferItemRows.push({
        id: `ti-${++idCounter}`,
        companyId: String(item.companyId ?? row.companyId),
        transferId: row.id,
        productId: String(item.productId),
        quantity: item.quantity as Prisma.Decimal,
        unitSnapshot: (item.unitSnapshot as string | null | undefined) ?? null,
        enteredQuantity:
          (item.enteredQuantity as Prisma.Decimal | null | undefined) ?? null,
        createdAt: now,
      });
    }
    return decorateTransfer(row);
  },
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    const matched = stockTransferRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      Object.assign(row, args.data, { updatedAt: new Date() });
    }
    return { count: matched.length };
  },
};

const stockTransferItemDelegate = {
  async create(args: { data: Record<string, unknown> }) {
    const row: FakeStockTransferItemRow = {
      id: `ti-${++idCounter}`,
      companyId: "",
      transferId: "",
      productId: "",
      quantity: new Prisma.Decimal(0),
      createdAt: new Date(),
      ...args.data,
    } as FakeStockTransferItemRow;
    stockTransferItemRows.push(row);
    return row;
  },
};

function purchaseItemsOf(purchaseId: string, companyId: string) {
  return purchaseItemRows
    .filter(
      (item) => item.purchaseId === purchaseId && item.companyId === companyId,
    )
    .map((item) => {
      const product = productRows.find(
        (candidate) =>
          candidate.id === item.productId &&
          candidate.companyId === companyId,
      );
      return {
        ...item,
        product: product
          ? { id: product.id, isActive: product.isActive, unit: product.unit }
          : null,
      };
    });
}

function receiptCountOf(purchaseId: string, companyId: string) {
  return purchaseReceiptRows.filter(
    (receipt) => receipt.purchaseId === purchaseId && receipt.companyId === companyId,
  ).length;
}

function decoratePurchase(row: FakePurchaseRow) {
  return {
    ...row,
    items: purchaseItemsOf(row.id, row.companyId),
    _count: { receipts: receiptCountOf(row.id, row.companyId) },
  };
}

function applyPurchaseOrderBy(
  rows: FakePurchaseRow[],
  orderBy: unknown,
): FakePurchaseRow[] {
  const clauses = Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [];
  if (clauses.length === 0) return rows;
  return [...rows].sort((a, b) => {
    for (const clause of clauses as Record<string, string>[]) {
      const [field, direction] = Object.entries(clause)[0] ?? [];
      if (!field) continue;
      const av = a[field as keyof FakePurchaseRow];
      const bv = b[field as keyof FakePurchaseRow];
      let cmp: number;
      if (av instanceof Date && bv instanceof Date) {
        cmp = av.getTime() - bv.getTime();
      } else {
        cmp = String(av ?? "").localeCompare(String(bv ?? ""));
      }
      if (cmp !== 0) return direction === "desc" ? -cmp : cmp;
    }
    return 0;
  });
}

const purchaseDelegate = {
  async findFirst(args: { where?: Where; orderBy?: unknown } = {}) {
    const matched = purchaseRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    const ordered = applyPurchaseOrderBy(matched, args.orderBy);
    const row = ordered[0];
    return row ? decoratePurchase(row) : null;
  },
  async findMany(args: { where?: Where; orderBy?: unknown } = {}) {
    const matched = purchaseRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    return applyPurchaseOrderBy(matched, args.orderBy).map(decoratePurchase);
  },
  async create(args: {
    data: Record<string, unknown> & {
      items?: { create?: Record<string, unknown>[] };
    };
  }) {
    const now = new Date();
    const { items, ...rest } = args.data;
    const row: FakePurchaseRow = {
      id: crypto.randomUUID(),
      companyId: "",
      purchaseNumber: "",
      supplierId: "",
      warehouseId: "",
      status: "DRAFT",
      note: null,
      expectedAt: null,
      orderedAt: null,
      receivedAt: null,
      cancelledAt: null,
      createdById: "",
      totalAmount: new Prisma.Decimal(0),
      createdAt: now,
      updatedAt: now,
      ...rest,
    } as FakePurchaseRow;
    purchaseRows.push(row);
    for (const item of items?.create ?? []) {
      purchaseItemRows.push({
        id: crypto.randomUUID(),
        companyId: String(item.companyId ?? row.companyId),
        purchaseId: row.id,
        productId: String(item.productId),
        enteredQuantity: item.enteredQuantity as Prisma.Decimal,
        unitSnapshot: String(item.unitSnapshot),
        conversionFactorSnapshot:
          item.conversionFactorSnapshot as Prisma.Decimal,
        baseQuantity: item.baseQuantity as Prisma.Decimal,
        purchasePrice: item.purchasePrice as Prisma.Decimal,
        baseUnitPrice: item.baseUnitPrice as Prisma.Decimal,
        lineTotal: item.lineTotal as Prisma.Decimal,
        receivedBaseQuantity: new Prisma.Decimal(0),
        createdAt: now,
        updatedAt: now,
      });
    }
    return { id: row.id, purchaseNumber: row.purchaseNumber };
  },
  async update(args: { where?: Where; data: Record<string, unknown> }) {
    const row = purchaseRows.find((candidate) =>
      matchWhere(candidate as never, args.where),
    );
    if (!row) {
      const error = new Error("Record to update not found.") as Error & {
        code?: string;
      };
      error.code = "P2025";
      throw error;
    }
    Object.assign(row, args.data, { updatedAt: new Date() });
    return decoratePurchase(row);
  },
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    const matched = purchaseRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      Object.assign(row, args.data, { updatedAt: new Date() });
    }
    return { count: matched.length };
  },
};

const purchaseItemDelegate = {
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    const matched = purchaseItemRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      for (const [field, value] of Object.entries(args.data)) {
        if (field === "receivedBaseQuantity") {
          const update = value as
            | { increment?: Prisma.Decimal }
            | Prisma.Decimal;
          if (update instanceof Prisma.Decimal) {
            row.receivedBaseQuantity = update;
          } else if (update?.increment !== undefined) {
            row.receivedBaseQuantity = row.receivedBaseQuantity.add(
              update.increment,
            );
          }
        } else {
          (row as unknown as Record<string, unknown>)[field] = value;
        }
      }
      row.updatedAt = new Date();
    }
    return { count: matched.length };
  },
  async deleteMany(args: { where?: Where }) {
    const matched = purchaseItemRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      purchaseItemRows.splice(purchaseItemRows.indexOf(row), 1);
    }
    return { count: matched.length };
  },
  async createMany(args: { data: Record<string, unknown>[] }) {
    for (const item of args.data) {
      purchaseItemRows.push({
        id: crypto.randomUUID(),
        companyId: "",
        purchaseId: "",
        productId: "",
        enteredQuantity: new Prisma.Decimal(0),
        unitSnapshot: "",
        conversionFactorSnapshot: new Prisma.Decimal(1),
        baseQuantity: new Prisma.Decimal(0),
        purchasePrice: new Prisma.Decimal(0),
        baseUnitPrice: new Prisma.Decimal(0),
        lineTotal: new Prisma.Decimal(0),
        receivedBaseQuantity: new Prisma.Decimal(0),
        createdAt: new Date(),
        updatedAt: new Date(),
        ...item,
      } as FakePurchaseItemRow);
    }
    return { count: args.data.length };
  },
};

const purchaseReceiptDelegate = {
  async findFirst(args: { where?: Where; orderBy?: unknown } = {}) {
    const matched = purchaseReceiptRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    const clauses = Array.isArray(args.orderBy)
      ? args.orderBy
      : args.orderBy
        ? [args.orderBy]
        : [];
    const ordered = [...matched].sort((a, b) => {
      for (const clause of clauses as Record<string, string>[]) {
        const [field, direction] = Object.entries(clause)[0] ?? [];
        if (!field) continue;
        const av = a[field as keyof FakePurchaseReceiptRow];
        const bv = b[field as keyof FakePurchaseReceiptRow];
        const cmp = String(av ?? "").localeCompare(String(bv ?? ""));
        if (cmp !== 0) return direction === "desc" ? -cmp : cmp;
      }
      return 0;
    });
    return ordered[0] ?? null;
  },
  async create(args: {
    data: Record<string, unknown> & {
      items?: { create?: Record<string, unknown>[] };
    };
    select?: unknown;
  }) {
    const now = new Date();
    const { items, ...rest } = args.data;
    const row: FakePurchaseReceiptRow = {
      id: crypto.randomUUID(),
      companyId: "",
      purchaseId: "",
      receiptNumber: "",
      receivedAt: now,
      receivedById: "",
      note: null,
      clientRequestId: null,
      createdAt: now,
      ...rest,
    } as FakePurchaseReceiptRow;
    purchaseReceiptRows.push(row);
    for (const item of items?.create ?? []) {
      purchaseReceiptItemRows.push({
        id: crypto.randomUUID(),
        companyId: String(item.companyId ?? row.companyId),
        receiptId: row.id,
        purchaseId: String(item.purchaseId ?? row.purchaseId),
        purchaseItemId: String(item.purchaseItemId),
        enteredQuantity: item.enteredQuantity as Prisma.Decimal,
        unitSnapshot: String(item.unitSnapshot),
        conversionFactorSnapshot:
          item.conversionFactorSnapshot as Prisma.Decimal,
        baseQuantity: item.baseQuantity as Prisma.Decimal,
        createdAt: now,
      });
    }
    return {
      id: row.id,
      receiptNumber: row.receiptNumber,
      purchaseId: row.purchaseId,
    };
  },
};

const companyDelegate = {
  async findUnique() {
    return {
      id: "co-a",
      costingMethod: fakeCostingMethod,
      costingActivatedAt: fakeCostingActivatedAt,
    };
  },
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    const where = args.where ?? {};
    const eligible =
      fakeCostingMethod === "LAST_COST" &&
      fakeCostingActivatedAt === null &&
      (where.costingMethod === undefined ||
        where.costingMethod === fakeCostingMethod) &&
      (where.costingActivatedAt === undefined ||
        where.costingActivatedAt === null);
    if (!eligible) return { count: 0 };
    if (args.data.costingMethod !== undefined) {
      fakeCostingMethod = String(args.data.costingMethod);
    }
    if (args.data.costingActivatedAt !== undefined) {
      fakeCostingActivatedAt = args.data.costingActivatedAt as Date;
    }
    return { count: 1 };
  },
};

function sortCostLayers(rows: FakeCostLayerRow[]): FakeCostLayerRow[] {
  return [...rows].sort((a, b) => {
    const time = a.receivedAt.getTime() - b.receivedAt.getTime();
    return time !== 0 ? time : a.id.localeCompare(b.id);
  });
}

const costLayerDelegate = {
  async findMany(
    args: { where?: Where; orderBy?: unknown } = {},
  ): Promise<FakeCostLayerRow[]> {
    const matched = costLayerRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    return sortCostLayers(matched);
  },
  async create(args: { data: Record<string, unknown> }) {
    const row: FakeCostLayerRow = {
      id: `layer-${++idCounter}`,
      companyId: "",
      productId: "",
      sourceType: "OPENING",
      sourceId: "",
      quantityIn: new Prisma.Decimal(0),
      quantityRemaining: new Prisma.Decimal(0),
      unitCost: new Prisma.Decimal(0),
      receivedAt: new Date(),
      createdAt: new Date(),
      ...args.data,
    } as FakeCostLayerRow;
    costLayerRows.push(row);
    return row;
  },
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    const matched = costLayerRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      for (const [field, value] of Object.entries(args.data)) {
        applyNumericUpdate(row as never, field, { [field]: value });
      }
    }
    return { count: matched.length };
  },
  async count(args: { where?: Where } = {}) {
    return costLayerRows.filter((row) =>
      matchWhere(row as never, args.where),
    ).length;
  },
  async aggregate(args: { where?: Where; _sum?: Record<string, boolean> }) {
    const matched = costLayerRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    const sum = matched.reduce(
      (acc, row) => acc.add(row.quantityRemaining),
      new Prisma.Decimal(0),
    );
    return { _sum: { quantityRemaining: sum } };
  },
};

const costConsumptionDelegate = makeRowsDelegate(costConsumptionRows, () => ({
  companyId: "",
  productId: "",
  layerId: "",
  saleId: null,
  saleItemId: null,
  referenceType: "",
  referenceId: "",
  quantity: new Prisma.Decimal(0),
  unitCost: new Prisma.Decimal(0),
  costAmount: new Prisma.Decimal(0),
  reversesConsumptionId: null,
  createdAt: new Date(),
}));

const costBalanceDelegate = {
  async findUnique(args: {
    where?: { companyId_productId?: { companyId: string; productId: string } };
  }) {
    const key = args.where?.companyId_productId;
    if (!key) return null;
    return (
      costBalanceRows.find(
        (row) =>
          row.companyId === key.companyId && row.productId === key.productId,
      ) ?? null
    );
  },
  async create(args: { data: Record<string, unknown> }) {
    const row: FakeCostBalanceRow = {
      companyId: String(args.data.companyId),
      productId: String(args.data.productId),
      averageUnitCost: args.data.averageUnitCost as Prisma.Decimal,
      totalQuantity: args.data.totalQuantity as Prisma.Decimal,
      totalValue: args.data.totalValue as Prisma.Decimal,
      updatedAt: new Date(),
      ...args.data,
    } as FakeCostBalanceRow;
    costBalanceRows.push(row);
    return row;
  },
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    const where = args.where ?? {};
    const matched = costBalanceRows.filter(
      (row) =>
        (where.companyId === undefined || row.companyId === where.companyId) &&
        (where.productId === undefined || row.productId === where.productId) &&
        (where.totalQuantity === undefined ||
          (row.totalQuantity as Prisma.Decimal).equals(
            where.totalQuantity as Prisma.Decimal,
          )) &&
        (where.totalValue === undefined ||
          (row.totalValue as Prisma.Decimal).equals(
            where.totalValue as Prisma.Decimal,
          )),
    );
    for (const row of matched) {
      for (const [field, value] of Object.entries(args.data)) {
        applyNumericUpdate(row as never, field, { [field]: value });
      }
      row.updatedAt = new Date();
    }
    return { count: matched.length };
  },
  async count(args: { where?: Where } = {}) {
    const where = args.where ?? {};
    return costBalanceRows.filter(
      (row) =>
        (where.companyId === undefined || row.companyId === where.companyId) &&
        (where.productId === undefined || row.productId === where.productId),
    ).length;
  },
  async aggregate(args: { where?: Where }) {
    const where = args.where ?? {};
    const matched = costBalanceRows.filter(
      (row) =>
        (where.companyId === undefined || row.companyId === where.companyId) &&
        (where.productId === undefined || row.productId === where.productId),
    );
    const sum = matched.reduce(
      (acc, row) => acc.add(row.totalValue),
      new Prisma.Decimal(0),
    );
    return { _sum: { totalValue: sum } };
  },
};

const saleItemDelegate = {
  async update(args: { where?: Where; data: Record<string, unknown> }) {
    const id = String(args.where?.id ?? "");
    for (const sale of saleRows) {
      const item = sale.items.find((candidate) => candidate.id === id);
      if (item) {
        Object.assign(item, args.data);
        return item;
      }
    }
    const error = new Error("Record to update not found.") as Error & {
      code?: string;
    };
    error.code = "P2025";
    throw error;
  },
  async findMany(args: { where?: Where } = {}) {
    const saleId = args.where?.saleId as string | undefined;
    const items: Record<string, unknown>[] = [];
    for (const sale of saleRows) {
      if (saleId && sale.id !== saleId) continue;
      for (const item of sale.items) {
        items.push({ ...item, saleId: sale.id });
      }
    }
    return items;
  },
};

const purchaseReceiptItemDelegate = {
  async findMany(
    args: { where?: Where; select?: unknown } = {},
  ): Promise<Record<string, unknown>[]> {
    const where = args.where ?? {};
    return purchaseReceiptItemRows
      .filter(
        (row) =>
          (where.receiptId === undefined || row.receiptId === where.receiptId) &&
          (where.companyId === undefined || row.companyId === where.companyId),
      )
      .map((row) => {
        const purchaseItem = purchaseItemRows.find(
          (candidate) => candidate.id === row.purchaseItemId,
        );
        return {
          ...row,
          purchaseItem: purchaseItem
            ? {
                productId: purchaseItem.productId,
                baseUnitPrice: purchaseItem.baseUnitPrice,
              }
            : null,
        };
      });
  },
};

const categoryDelegate = makeRowsDelegate<{
  id: string;
  companyId: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}>([] as never, () => ({
  companyId: "",
  name: "",
  description: null,
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
}));

interface FakeInventoryClient {
  product: Delegate;
  productUnit: Delegate;
  productStock: Omit<Delegate, "findUnique"> & {
    findUnique(args: { where: Where }): Promise<unknown>;
  };
  warehouse: (typeof fakeWarehousePrisma)["warehouse"];
  stockMovement: Delegate;
  sale: typeof saleDelegate;
  stockTransfer: typeof stockTransferDelegate;
  stockTransferItem: typeof stockTransferItemDelegate;
  purchase: typeof purchaseDelegate;
  purchaseItem: typeof purchaseItemDelegate;
  purchaseReceipt: typeof purchaseReceiptDelegate;
  purchaseReceiptItem: typeof purchaseReceiptItemDelegate;
  saleItem: typeof saleItemDelegate;
  company: typeof companyDelegate;
  inventoryCostLayer: typeof costLayerDelegate;
  inventoryCostConsumption: typeof costConsumptionDelegate;
  productCostBalance: typeof costBalanceDelegate;
  businessPartner: (typeof fakePartnerPrisma)["businessPartner"];
  category: Delegate;
  $transaction(
    callback: (tx: FakeInventoryClient) => Promise<unknown> | unknown,
  ): Promise<unknown>;
}

function cloneValue(value: unknown): unknown {
  if (value instanceof Prisma.Decimal) return new Prisma.Decimal(value.toString());
  if (value instanceof Date) return new Date(value.getTime());
  if (Array.isArray(value)) return value.map(cloneValue);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = cloneValue(entry);
    }
    return out;
  }
  return value;
}

function snapshotRows() {
  return [
    productRows,
    productUnitRows,
    productStockRows,
    stockMovementRows,
    saleRows,
    stockTransferRows,
    stockTransferItemRows,
    purchaseRows,
    purchaseItemRows,
    purchaseReceiptRows,
    purchaseReceiptItemRows,
    costLayerRows,
    costConsumptionRows,
    costBalanceRows,
    warehouseRows,
  ].map((rows) => rows.map((row) => cloneValue(row)));
}

let snapshotCostingMethod = "LAST_COST";
let snapshotCostingActivatedAt: Date | null = null;

function restoreRows(snapshot: unknown[][]) {
  const targets = [
    productRows,
    productUnitRows,
    productStockRows,
    stockMovementRows,
    saleRows,
    stockTransferRows,
    stockTransferItemRows,
    purchaseRows,
    purchaseItemRows,
    purchaseReceiptRows,
    purchaseReceiptItemRows,
    costLayerRows,
    costConsumptionRows,
    costBalanceRows,
    warehouseRows,
  ];
  targets.forEach((rows, index) => {
    rows.length = 0;
    rows.push(...(snapshot[index] as never[]));
  });
}

const client: FakeInventoryClient = {
  product: productDelegate,
  productUnit: productUnitDelegate,
  productStock: {
    ...productStockDelegate,
    async findUnique(args: { where: Where }) {
      const compound = args.where.companyId_productId_warehouseId as
        | Where
        | undefined;
      if (compound) {
        return (
          productStockRows.find(
            (row) =>
              row.companyId === compound.companyId &&
              row.productId === compound.productId &&
              row.warehouseId === compound.warehouseId,
          ) ?? null
        );
      }
      return (
        productStockRows.find((row) => matchWhere(row as never, args.where)) ??
        null
      );
    },
  },
  warehouse: fakeWarehousePrisma.warehouse,
  stockMovement: stockMovementDelegate,
  sale: saleDelegate,
  stockTransfer: stockTransferDelegate,
  stockTransferItem: stockTransferItemDelegate,
  purchase: purchaseDelegate,
  purchaseItem: purchaseItemDelegate,
  purchaseReceipt: purchaseReceiptDelegate,
  purchaseReceiptItem: purchaseReceiptItemDelegate,
  saleItem: saleItemDelegate,
  company: companyDelegate,
  inventoryCostLayer: costLayerDelegate,
  inventoryCostConsumption: costConsumptionDelegate,
  productCostBalance: costBalanceDelegate,
  businessPartner: fakePartnerPrisma.businessPartner,
  category: categoryDelegate as never,
  async $transaction(callback) {
    const snapshot = snapshotRows();
    snapshotCostingMethod = fakeCostingMethod;
    snapshotCostingActivatedAt = fakeCostingActivatedAt;
    try {
      return await callback(client);
    } catch (error) {
      restoreRows(snapshot);
      fakeCostingMethod = snapshotCostingMethod;
      fakeCostingActivatedAt = snapshotCostingActivatedAt;
      throw error;
    }
  },
};

export const fakeInventoryPrisma = client;
