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
  taxCategory: string;
  priceIncludesVat: boolean;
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
  inputVatAmount?: Prisma.Decimal;
  vatRecoverable?: boolean;
  taxInvoiceNumber?: string | null;
  taxInvoiceDate?: Date | null;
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
  outputVatTotal?: Prisma.Decimal;
  clientRequestId: string | null;
  warehouseId: string | null;
  voidedAt: Date | null;
  voidedById: string | null;
  voidReason: string | null;
  customerId?: string | null;
  customerNameSnapshot?: string | null;
  customerAddressSnapshot?: string | null;
  customerNpwpSnapshot?: string | null;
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

export interface FakeJournalEntryRow {
  id: string;
  companyId: string;
  entryNumber: string;
  entryDate: Date;
  sourceType: string;
  sourceId: string;
  description: string;
  memo: string | null;
  status: string;
  reversesEntryId: string | null;
  createdById: string;
  createdAt: Date;
}

export interface FakeJournalEntryLineRow {
  id: string;
  companyId: string;
  journalEntryId: string;
  accountId: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  memo: string | null;
  createdAt: Date;
}

export interface FakeAccountMappingRow {
  companyId: string;
  purpose: string;
  accountId: string;
  updatedAt: Date;
}

export interface FakeAccountRow {
  id: string;
  companyId: string;
  code: string;
  name: string;
  type: string;
  parentId: string | null;
  isPostable: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeAuditLogRow {
  id: string;
  companyId: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string | null;
  description: string;
  beforeState: unknown;
  afterState: unknown;
  metadata: unknown;
  createdAt: Date;
}

export interface FakeStockOpnameSessionRow {
  id: string;
  companyId: string;
  opnameNumber: string;
  warehouseId: string;
  status: string;
  note: string | null;
  createdById: string;
  countingStartedAt: Date | null;
  submittedAt: Date | null;
  postedAt: Date | null;
  postedById: string | null;
  cancelledAt: Date | null;
  cancelledById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeStockOpnameLineRow {
  id: string;
  companyId: string;
  sessionId: string;
  productId: string;
  expectedQuantity: Prisma.Decimal;
  countedQuantity: Prisma.Decimal | null;
  countedById: string | null;
  countedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeExpenseRow {
  id: string;
  companyId: string;
  expenseNumber: string;
  expenseAccountId: string;
  expenseDate: Date;
  amount: Prisma.Decimal;
  description: string;
  reference: string | null;
  memo: string | null;
  paymentMethod: string;
  status: string;
  clientRequestId: string | null;
  postedAt: Date | null;
  postedById: string | null;
  voidedAt: Date | null;
  voidedById: string | null;
  voidReason: string | null;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeFixedAssetRow {
  id: string;
  companyId: string;
  code: string;
  name: string;
  category: string | null;
  acquisitionDate: Date;
  cost: Prisma.Decimal;
  salvageValue: Prisma.Decimal;
  usefulLifeMonths: number;
  monthlyDepreciation: Prisma.Decimal;
  accumulatedDepreciation: Prisma.Decimal;
  status: string;
  method: string;
  paymentMethod: string | null;
  onCredit: boolean;
  notes: string | null;
  disposedAt: Date | null;
  disposalDate: Date | null;
  disposalProceeds: Prisma.Decimal | null;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeFixedAssetDepreciationRow {
  id: string;
  companyId: string;
  fixedAssetId: string;
  periodMonth: string;
  amount: Prisma.Decimal;
  entryDate: Date;
  postedById: string;
  createdAt: Date;
}

export interface FakeSupplierPaymentRow {
  id: string;
  companyId: string;
  paymentNumber: string;
  supplierId: string;
  paymentDate: Date;
  amount: Prisma.Decimal;
  paymentMethod: string;
  reference: string | null;
  memo: string | null;
  status: string;
  clientRequestId: string | null;
  postedAt: Date | null;
  postedById: string | null;
  voidedAt: Date | null;
  voidedById: string | null;
  voidReason: string | null;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeSupplierPaymentAllocationRow {
  id: string;
  companyId: string;
  paymentId: string;
  receiptId: string;
  amount: Prisma.Decimal;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeOpeningBalanceRow {
  id: string;
  companyId: string;
  balanceNumber: string;
  effectiveDate: Date;
  memo: string | null;
  status: string;
  clientRequestId: string | null;
  postedAt: Date | null;
  postedById: string | null;
  voidedAt: Date | null;
  voidedById: string | null;
  voidReason: string | null;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeOpeningBalanceLineRow {
  id: string;
  companyId: string;
  openingBalanceId: string;
  accountId: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeStatementMappingRow {
  id: string;
  companyId: string;
  accountId: string;
  statementLine: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeStatementNoteRow {
  id: string;
  companyId: string;
  sectionKey: string;
  title: string;
  content: string;
  updatedById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export const journalEntryRows: FakeJournalEntryRow[] = [];
export const journalEntryLineRows: FakeJournalEntryLineRow[] = [];
export const accountMappingRows: FakeAccountMappingRow[] = [];
export const accountRows: FakeAccountRow[] = [];
export const auditLogRows: FakeAuditLogRow[] = [];
export const stockOpnameSessionRows: FakeStockOpnameSessionRow[] = [];
export const stockOpnameLineRows: FakeStockOpnameLineRow[] = [];
export const expenseRows: FakeExpenseRow[] = [];
export const fixedAssetRows: FakeFixedAssetRow[] = [];
export interface FakeUserRow {
  id: string;
  companyId: string;
  fullName: string;
  email: string;
  passwordHash: string;
  role: string;
  isActive: boolean;
  defaultBranchId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export const userRows: FakeUserRow[] = [];
export interface FakeBranchRow {
  id: string;
  companyId: string;
  code: string;
  name: string;
  status: string;
  address: string | null;
  timezone: string;
  createdAt: Date;
  updatedAt: Date;
}
export const branchRows: FakeBranchRow[] = [];
export const userBranchAccessRows: {
  companyId: string;
  userId: string;
  branchId: string;
  createdAt: Date;
}[] = [];
export const fixedAssetDepreciationRows: FakeFixedAssetDepreciationRow[] = [];
export const supplierPaymentRows: FakeSupplierPaymentRow[] = [];
export const supplierPaymentAllocationRows: FakeSupplierPaymentAllocationRow[] = [];
export const openingBalanceRows: FakeOpeningBalanceRow[] = [];
export const openingBalanceLineRows: FakeOpeningBalanceLineRow[] = [];
export const statementMappingRows: FakeStatementMappingRow[] = [];
export const statementNoteRows: FakeStatementNoteRow[] = [];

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
  journalEntries = [],
  journalEntryLines = [],
  accountMappings = [],
  accounts = [],
  auditLogs = [],
  stockOpnameSessions = [],
  stockOpnameLines = [],
  expenses = [],
  supplierPayments = [],
  supplierPaymentAllocations = [],
  openingBalances = [],
  openingBalanceLines = [],
  fixedAssets = [],
  fixedAssetDepreciations = [],
  userBranchAccesses = [],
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
  journalEntries?: FakeJournalEntryRow[];
  journalEntryLines?: FakeJournalEntryLineRow[];
  accountMappings?: FakeAccountMappingRow[];
  accounts?: FakeAccountRow[];
  auditLogs?: FakeAuditLogRow[];
  stockOpnameSessions?: FakeStockOpnameSessionRow[];
  stockOpnameLines?: FakeStockOpnameLineRow[];
  expenses?: FakeExpenseRow[];
  supplierPayments?: FakeSupplierPaymentRow[];
  supplierPaymentAllocations?: FakeSupplierPaymentAllocationRow[];
  openingBalances?: FakeOpeningBalanceRow[];
  openingBalanceLines?: FakeOpeningBalanceLineRow[];
  fixedAssets?: FakeFixedAssetRow[];
  fixedAssetDepreciations?: FakeFixedAssetDepreciationRow[];
  userBranchAccesses?: {
    companyId: string;
    userId: string;
    branchId: string;
    createdAt?: Date;
  }[];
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
  journalEntryRows.length = 0;
  journalEntryLineRows.length = 0;
  accountMappingRows.length = 0;
  accountRows.length = 0;
  auditLogRows.length = 0;
  stockOpnameSessionRows.length = 0;
  stockOpnameLineRows.length = 0;
  expenseRows.length = 0;
  supplierPaymentRows.length = 0;
  supplierPaymentAllocationRows.length = 0;
  openingBalanceRows.length = 0;
  openingBalanceLineRows.length = 0;
  fixedAssetRows.length = 0;
  fixedAssetDepreciationRows.length = 0;
  userBranchAccessRows.length = 0;
  userRows.length = 0;
  branchRows.length = 0;
  statementMappingRows.length = 0;
  statementNoteRows.length = 0;
  companyTaxProfileRows.length = 0;
  taxRuleRowsFake.length = 0;
  taxAccountMappingRows.length = 0;
  taxAssessmentRows.length = 0;
  taxSettlementRows.length = 0;
  employeeTaxProfileRows.length = 0;
  payrollRunRows.length = 0;
  payrollLineRows.length = 0;
  taxWithholdingRows.length = 0;
  saleInvoiceRows.length = 0;
  invoiceDocumentVersionRows.length = 0;
  invoiceNumberCounterRows.length = 0;
  documentAnchorRows.length = 0;
  fakeCostingMethod = costingMethod;
  fakeCostingActivatedAt = costingMethod === "LAST_COST" ? null : new Date();
  productRows.push(...products);
  productUnitRows.push(...productUnits);
  productStockRows.push(...productStocks);
  resetWarehouseRows(warehouses);
  // Auto-provision an ACTIVE branch for every warehouse branchId so fixtures
  // satisfy the Feature 20.3 branch-write checks without extra boilerplate.
  // Existing branchRows (explicitly seeded) always win.
  for (const warehouse of warehouseRows) {
    if (!warehouse.branchId) continue;
    const exists = branchRows.some(
      (row) =>
        row.id === warehouse.branchId && row.companyId === warehouse.companyId,
    );
    if (!exists) {
      const now = new Date();
      branchRows.push({
        id: warehouse.branchId,
        companyId: warehouse.companyId,
        code: warehouse.branchId,
        name: `Cabang ${warehouse.branchId}`,
        status: "ACTIVE",
        address: null,
        timezone: "Asia/Jakarta",
        createdAt: now,
        updatedAt: now,
      });
    }
  }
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
  journalEntryRows.push(...journalEntries);
  journalEntryLineRows.push(...journalEntryLines);
  accountMappingRows.push(...accountMappings);
  accountRows.push(...accounts);
  auditLogRows.push(...auditLogs);
  stockOpnameSessionRows.push(...stockOpnameSessions);
  stockOpnameLineRows.push(...stockOpnameLines);
  expenseRows.push(...expenses);
  supplierPaymentRows.push(...supplierPayments);
  supplierPaymentAllocationRows.push(...supplierPaymentAllocations);
  openingBalanceRows.push(...openingBalances);
  openingBalanceLineRows.push(...openingBalanceLines);
  fixedAssetRows.push(...fixedAssets);
  fixedAssetDepreciationRows.push(...fixedAssetDepreciations);
  userBranchAccessRows.push(
    ...userBranchAccesses.map((row) => ({
      createdAt: new Date(),
      ...row,
    })),
  );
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
    taxCategory: "STANDARD",
    priceIncludesVat: false,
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

export function makeExpense(
  overrides: Partial<FakeExpenseRow> & {
    id: string;
    companyId: string;
    expenseNumber: string;
    expenseAccountId: string;
  },
): FakeExpenseRow {
  const now = new Date("2026-01-01T00:00:00Z");
  return {
    expenseDate: new Date("2026-01-01T00:00:00Z"),
    amount: new Prisma.Decimal(0),
    description: "Pengeluaran uji",
    reference: null,
    memo: null,
    paymentMethod: "CASH",
    status: "DRAFT",
    clientRequestId: null,
    postedAt: null,
    postedById: null,
    voidedAt: null,
    voidedById: null,
    voidReason: null,
    createdById: "user-1",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function makeSupplierPayment(
  overrides: Partial<FakeSupplierPaymentRow> & {
    id: string;
    companyId: string;
    paymentNumber: string;
    supplierId: string;
  },
): FakeSupplierPaymentRow {
  const now = new Date("2026-01-01T00:00:00Z");
  return {
    paymentDate: new Date("2026-01-01T00:00:00Z"),
    amount: new Prisma.Decimal(0),
    paymentMethod: "CASH",
    reference: null,
    memo: null,
    status: "DRAFT",
    clientRequestId: null,
    postedAt: null,
    postedById: null,
    voidedAt: null,
    voidedById: null,
    voidReason: null,
    createdById: "user-1",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function makeSupplierPaymentAllocation(
  overrides: Partial<FakeSupplierPaymentAllocationRow> & {
    id: string;
    companyId: string;
    paymentId: string;
    receiptId: string;
  },
): FakeSupplierPaymentAllocationRow {
  const now = new Date("2026-01-01T00:00:00Z");
  return {
    amount: new Prisma.Decimal(0),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function compareValues(value: unknown, operand: unknown): number {
  if (value instanceof Date && operand instanceof Date) {
    return value.getTime() - operand.getTime();
  }
  if (typeof value === "string" && typeof operand === "string") {
    return value < operand ? -1 : value > operand ? 1 : 0;
  }
  if (value instanceof Date || operand instanceof Date) {
    // Incomparable types (e.g. null field vs Date bound) never match.
    return Number.NaN;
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
    if ("not" in cond) {
      const { not, ...rest } = cond;
      if (value === not) return false;
      return Object.keys(rest).length === 0
        ? true
        : matchesCondition(value, rest);
    }
    if ("startsWith" in cond) {
      return String(value ?? "").startsWith(String(cond.startsWith ?? ""));
    }
    if (value === null || value === undefined) return false;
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
    if ("notIn" in cond && Array.isArray(cond.notIn)) {
      return !cond.notIn.includes(value);
    }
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
  taxCategory: "STANDARD",
  priceIncludesVat: false,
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
            taxProfile: null,
            ...((row as unknown as Record<string, unknown>).company as
              | Record<string, unknown>
              | undefined),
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
    const saleId = crypto.randomUUID();
    const row: FakeSaleRow = {
      id: saleId,
      companyId: "",
      transactionNumber: "",
      cashierId: "",
      paymentMethod: "CASH",
      status: "COMPLETED",
      totalAmount: new Prisma.Decimal(0),
      outputVatTotal: new Prisma.Decimal(0),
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
  async aggregate(args: { where?: Where; _sum?: Record<string, boolean> } = {}) {
    const matched = saleRows.filter((row) => matchWhere(row as never, args.where));
    const sums: Record<string, Prisma.Decimal | null> = {};
    for (const key of Object.keys(args._sum ?? {})) {
      sums[key] = matched.reduce(
        (acc, row) =>
          acc.add(
            ((row as unknown as Record<string, unknown>)[key] as Prisma.Decimal) ?? 0,
          ),
        new Prisma.Decimal(0),
      );
    }
    return { _sum: sums };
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

function purchaseOfReceipt(receipt: FakePurchaseReceiptRow) {
  const purchase = purchaseRows.find(
    (row) =>
      row.id === receipt.purchaseId && row.companyId === receipt.companyId,
  );
  return purchase
    ? {
        id: purchase.id,
        purchaseNumber: purchase.purchaseNumber,
        supplierId: purchase.supplierId,
        status: purchase.status,
      }
    : null;
}

function decoratePurchaseReceipt(row: FakePurchaseReceiptRow) {
  return { ...row, purchase: purchaseOfReceipt(row) };
}

function receiptMatchesWhere(
  row: FakePurchaseReceiptRow,
  where: Where | undefined,
): boolean {
  if (!where) return true;
  const { purchase, ...rest } = where;
  if (!matchWhere(row as never, rest)) return false;
  if (purchase === undefined) return true;
  const purchaseRow = purchaseOfReceipt(row);
  const condition = (purchase as { is?: Where; supplierId?: unknown }) ?? {};
  const nested = (condition.is ?? condition) as Where;
  if (!purchaseRow) return false;
  for (const [key, value] of Object.entries(nested)) {
    if ((purchaseRow as Record<string, unknown>)[key] !== value) return false;
  }
  return true;
}

const purchaseReceiptDelegate = {
  async findFirst(args: { where?: Where; orderBy?: unknown } = {}) {
    const matched = purchaseReceiptRows.filter((row) =>
      receiptMatchesWhere(row, args.where),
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
    const row = ordered[0];
    return row ? decoratePurchaseReceipt(row) : null;
  },
  async findMany(
    args: {
      where?: Where;
      orderBy?: unknown;
      skip?: number;
      take?: number;
      select?: unknown;
    } = {},
  ) {
    let matched = purchaseReceiptRows.filter((row) =>
      receiptMatchesWhere(row, args.where),
    );
    const clauses = Array.isArray(args.orderBy)
      ? args.orderBy
      : args.orderBy
        ? [args.orderBy]
        : [];
    matched = [...matched].sort((a, b) => {
      for (const clause of clauses as Record<string, string>[]) {
        const [field, direction] = Object.entries(clause)[0] ?? [];
        if (!field) continue;
        const av = a[field as keyof FakePurchaseReceiptRow];
        const bv = b[field as keyof FakePurchaseReceiptRow];
        const cmp =
          av instanceof Date && bv instanceof Date
            ? av.getTime() - bv.getTime()
            : String(av ?? "").localeCompare(String(bv ?? ""));
        if (cmp !== 0) return direction === "desc" ? -cmp : cmp;
      }
      return 0;
    });
    if (args.skip) matched = matched.slice(args.skip);
    if (args.take !== undefined) matched = matched.slice(0, args.take);
    return matched.map(decoratePurchaseReceipt);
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
      inputVatAmount: row.inputVatAmount,
      vatRecoverable: row.vatRecoverable,
    };
  },
  async aggregate(args: { where?: Where; _sum?: Record<string, boolean> } = {}) {
    const matched = purchaseReceiptRows.filter((row) =>
      receiptMatchesWhere(row, args.where),
    );
    const sums: Record<string, Prisma.Decimal | null> = {};
    for (const key of Object.keys(args._sum ?? {})) {
      sums[key] = matched.reduce(
        (acc, row) =>
          acc.add(
            ((row as unknown as Record<string, unknown>)[key] as Prisma.Decimal) ?? 0,
          ),
        new Prisma.Decimal(0),
      );
    }
    return { _sum: sums };
  },
};

export let fakeCompanyDefaultBranchId: string | null = "branch-pusat";
export function setFakeCompanyDefaultBranchId(id: string | null) {
  fakeCompanyDefaultBranchId = id;
}

const companyDelegate = {
  async findUnique() {
    return {
      id: "co-a",
      costingMethod: fakeCostingMethod,
      costingActivatedAt: fakeCostingActivatedAt,
      defaultBranchId: fakeCompanyDefaultBranchId,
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

function p2002(): Error & { code: string } {
  const error = new Error("Unique constraint failed") as Error & {
    code: string;
  };
  error.code = "P2002";
  return error;
}

function sortJournalEntries(
  rows: FakeJournalEntryRow[],
  orderBy: unknown,
): FakeJournalEntryRow[] {
  const specs = Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [];
  const sorted = [...rows];
  for (const spec of [...specs].reverse()) {
    const entry = spec as Record<string, string>;
    const [field, direction] = Object.entries(entry)[0] ?? [];
    if (!field) continue;
    sorted.sort((a, b) => {
      const av = (a as unknown as Record<string, unknown>)[field];
      const bv = (b as unknown as Record<string, unknown>)[field];
      const cmp =
        av instanceof Date && bv instanceof Date
          ? av.getTime() - bv.getTime()
          : String(av ?? "").localeCompare(String(bv ?? ""));
      return direction === "desc" ? -cmp : cmp;
    });
  }
  return sorted;
}

function decorateJournalEntry(row: FakeJournalEntryRow) {
  return {
    ...row,
    lines: journalEntryLineRows.filter(
      (line) =>
        line.journalEntryId === row.id && line.companyId === row.companyId,
    ),
    reversedBy: journalEntryRows.filter(
      (entry) => entry.reversesEntryId === row.id,
    ),
  };
}

const journalEntryDelegate = {
  async findFirst(args: { where?: Where; orderBy?: unknown } = {}) {
    const matched = journalEntryRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    const sorted = sortJournalEntries(matched, args.orderBy);
    const row = sorted[0];
    return row ? decorateJournalEntry(row) : null;
  },
  async findMany(args: { where?: Where; orderBy?: unknown; skip?: number; take?: number } = {}) {
    let matched = journalEntryRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    matched = sortJournalEntries(matched, args.orderBy);
    if (args.skip) matched = matched.slice(args.skip);
    if (args.take !== undefined) matched = matched.slice(0, args.take);
    return matched.map(decorateJournalEntry);
  },
  async findUnique(args: { where?: Where }) {
    const row = journalEntryRows.find((row) =>
      matchWhere(row as never, args.where),
    );
    return row ? decorateJournalEntry(row) : null;
  },
  async count(args: { where?: Where } = {}) {
    return journalEntryRows.filter((row) =>
      matchWhere(row as never, args.where),
    ).length;
  },
  async create(args: {
    data: Record<string, unknown> & {
      lines?: { create?: Record<string, unknown>[] };
    };
  }) {
    const data = args.data;
    const duplicate = journalEntryRows.some(
      (row) =>
        row.companyId === data.companyId &&
        ((row.sourceType === data.sourceType &&
          row.sourceId === data.sourceId) ||
          (data.reversesEntryId != null &&
            row.reversesEntryId === data.reversesEntryId) ||
          row.entryNumber === data.entryNumber),
    );
    if (duplicate) throw p2002();

    const now = new Date();
    const row: FakeJournalEntryRow = {
      id: `jrn-${++idCounter}`,
      companyId: data.companyId as string,
      entryNumber: data.entryNumber as string,
      entryDate: (data.entryDate as Date) ?? now,
      sourceType: data.sourceType as string,
      sourceId: data.sourceId as string,
      description: data.description as string,
      memo: (data.memo as string | null) ?? null,
      status: (data.status as string) ?? "POSTED",
      reversesEntryId: (data.reversesEntryId as string | null) ?? null,
      createdById: data.createdById as string,
      createdAt: now,
    };
    journalEntryRows.push(row);

    const lineCreates = data.lines?.create ?? [];
    for (const lineData of lineCreates) {
      journalEntryLineRows.push({
        id: `jrl-${++idCounter}`,
        companyId: (lineData.companyId as string) ?? row.companyId,
        journalEntryId: row.id,
        accountId: lineData.accountId as string,
        debit: lineData.debit as Prisma.Decimal,
        credit: lineData.credit as Prisma.Decimal,
        memo: (lineData.memo as string | null) ?? null,
        createdAt: now,
      });
    }
    return decorateJournalEntry(row);
  },
  async update(args: { where?: Where; data: Record<string, unknown> }) {
    const row = journalEntryRows.find((candidate) =>
      matchWhere(candidate as never, args.where),
    );
    if (!row) {
      const error = new Error("Record to update not found.") as Error & { code?: string };
      error.code = "P2025";
      throw error;
    }
    Object.assign(row, args.data);
    return decorateJournalEntry(row);
  },
};

const accountMappingDelegate = {
  async findMany(args: { where?: Where } = {}) {
    return accountMappingRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
  },
  async findFirst(args: { where?: Where } = {}) {
    return (
      accountMappingRows.find((row) => matchWhere(row as never, args.where)) ??
      null
    );
  },
  async upsert(args: {
    where: { companyId_purpose: { companyId: string; purpose: string } };
    create: Record<string, unknown>;
    update: Record<string, unknown>;
  }) {
    const { companyId, purpose } = args.where.companyId_purpose;
    const existing = accountMappingRows.find(
      (row) => row.companyId === companyId && row.purpose === purpose,
    );
    if (existing) {
      Object.assign(existing, args.update, { updatedAt: new Date() });
      return existing;
    }
    const row: FakeAccountMappingRow = {
      companyId,
      purpose,
      accountId: args.create.accountId as string,
      updatedAt: new Date(),
    };
    accountMappingRows.push(row);
    return row;
  },
  async deleteMany(args: { where?: Where } = {}) {
    const matched = accountMappingRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      accountMappingRows.splice(accountMappingRows.indexOf(row), 1);
    }
    return { count: matched.length };
  },
};

const auditLogDelegate = {
  async create(args: { data: Record<string, unknown> }) {
    const row: FakeAuditLogRow = {
      id: `audit-${++idCounter}`,
      companyId: "",
      actorId: "",
      actorName: "",
      actorRole: "",
      action: "",
      entityType: "",
      entityId: null,
      description: "",
      beforeState: null,
      afterState: null,
      metadata: null,
      createdAt: new Date(),
      ...args.data,
    } as FakeAuditLogRow;
    auditLogRows.push(row);
    return row;
  },
  async findMany(
    args: {
      where?: Where;
      orderBy?: unknown;
      skip?: number;
      take?: number;
      select?: unknown;
      distinct?: unknown;
    } = {},
  ) {
    let matched = auditLogRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    const specs = Array.isArray(args.orderBy)
      ? args.orderBy
      : args.orderBy
        ? [args.orderBy]
        : [];
    for (const spec of [...specs].reverse()) {
      const entry = spec as Record<string, string>;
      const [field, direction] = Object.entries(entry)[0] ?? [];
      if (!field) continue;
      matched = [...matched].sort((a, b) => {
        const av = (a as unknown as Record<string, unknown>)[field];
        const bv = (b as unknown as Record<string, unknown>)[field];
        const cmp =
          av instanceof Date && bv instanceof Date
            ? av.getTime() - bv.getTime()
            : String(av ?? "").localeCompare(String(bv ?? ""));
        return direction === "desc" ? -cmp : cmp;
      });
    }
    if (args.skip) matched = matched.slice(args.skip);
    if (args.take !== undefined) matched = matched.slice(0, args.take);
    return matched;
  },
  async findFirst(args: { where?: Where } = {}) {
    return (
      auditLogRows.find((row) => matchWhere(row as never, args.where)) ?? null
    );
  },
  async count(args: { where?: Where } = {}) {
    return auditLogRows.filter((row) =>
      matchWhere(row as never, args.where),
    ).length;
  },
};

const stockOpnameSessionDelegate = {
  async findFirst(args: { where?: Where; orderBy?: unknown } = {}) {
    return (
      stockOpnameSessionRows.find((row) =>
        matchWhere(row as never, args.where),
      ) ?? null
    );
  },
  async findMany(
    args: {
      where?: Where;
      orderBy?: unknown;
      skip?: number;
      take?: number;
    } = {},
  ) {
    let matched = stockOpnameSessionRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    const specs = Array.isArray(args.orderBy)
      ? args.orderBy
      : args.orderBy
        ? [args.orderBy]
        : [];
    for (const spec of [...specs].reverse()) {
      const entry = spec as Record<string, string>;
      const [field, direction] = Object.entries(entry)[0] ?? [];
      if (!field || field === "createdAt") {
        matched = [...matched].sort((a, b) => {
          const cmp = a.createdAt.getTime() - b.createdAt.getTime();
          return direction === "desc" ? -cmp : cmp;
        });
      }
    }
    if (args.skip) matched = matched.slice(args.skip);
    if (args.take !== undefined) matched = matched.slice(0, args.take);
    return matched;
  },
  async count(args: { where?: Where } = {}) {
    return stockOpnameSessionRows.filter((row) =>
      matchWhere(row as never, args.where),
    ).length;
  },
  async create(args: { data: Record<string, unknown> }) {
    const now = new Date();
    const row: FakeStockOpnameSessionRow = {
      id: crypto.randomUUID(),
      companyId: "",
      opnameNumber: "",
      warehouseId: "",
      status: "DRAFT",
      note: null,
      createdById: "",
      countingStartedAt: null,
      submittedAt: null,
      postedAt: null,
      postedById: null,
      cancelledAt: null,
      cancelledById: null,
      createdAt: now,
      updatedAt: now,
      ...args.data,
    } as FakeStockOpnameSessionRow;
    stockOpnameSessionRows.push(row);
    return row;
  },
  async update(args: { where?: Where; data: Record<string, unknown> }) {
    const row = stockOpnameSessionRows.find((candidate) =>
      matchWhere(candidate as never, args.where),
    );
    if (!row) throw new Error("Record to update not found.");
    Object.assign(row, args.data, { updatedAt: new Date() });
    return row;
  },
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    const matched = stockOpnameSessionRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      Object.assign(row, args.data, { updatedAt: new Date() });
    }
    return { count: matched.length };
  },
};

const stockOpnameLineDelegate = {
  async findFirst(args: { where?: Where } = {}) {
    return (
      stockOpnameLineRows.find((row) =>
        matchWhere(row as never, args.where),
      ) ?? null
    );
  },
  async findMany(args: { where?: Where; orderBy?: unknown } = {}) {
    return stockOpnameLineRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
  },
  async count(args: { where?: Where } = {}) {
    return stockOpnameLineRows.filter((row) =>
      matchWhere(row as never, args.where),
    ).length;
  },
  async createMany(args: { data: Record<string, unknown>[] }) {
    const now = new Date();
    for (const data of args.data) {
      stockOpnameLineRows.push({
        id: crypto.randomUUID(),
        countedQuantity: null,
        countedById: null,
        countedAt: null,
        createdAt: now,
        updatedAt: now,
        ...data,
      } as FakeStockOpnameLineRow);
    }
    return { count: args.data.length };
  },
  async update(args: { where?: Where; data: Record<string, unknown> }) {
    const row = stockOpnameLineRows.find((candidate) =>
      matchWhere(candidate as never, args.where),
    );
    if (!row) throw new Error("Record to update not found.");
    Object.assign(row, args.data, { updatedAt: new Date() });
    return row;
  },
};

function sortByFields<T extends object>(
  rows: T[],
  orderBy: unknown,
): T[] {
  const specs = Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [];
  const sorted = [...rows];
  for (const spec of [...specs].reverse()) {
    const entry = spec as Record<string, string>;
    const [field, direction] = Object.entries(entry)[0] ?? [];
    if (!field) continue;
    sorted.sort((a, b) => {
      const av = (a as Record<string, unknown>)[field];
      const bv = (b as Record<string, unknown>)[field];
      const cmp =
        av instanceof Date && bv instanceof Date
          ? av.getTime() - bv.getTime()
          : String(av ?? "").localeCompare(String(bv ?? ""));
      return direction === "desc" ? -cmp : cmp;
    });
  }
  return sorted;
}

function userName(userId: string | null): { fullName: string } | null {
  return userId ? { fullName: `User ${userId}` } : null;
}

function decorateExpense(row: FakeExpenseRow) {
  const account = accountRows.find(
    (candidate) =>
      candidate.id === row.expenseAccountId &&
      candidate.companyId === row.companyId,
  );
  return {
    ...row,
    expenseAccount: account
      ? {
          id: account.id,
          code: account.code,
          name: account.name,
          type: account.type,
          isActive: account.isActive,
          isPostable: account.isPostable,
        }
      : null,
    createdBy: userName(row.createdById),
    postedBy: userName(row.postedById),
    voidedBy: userName(row.voidedById),
  };
}

function allocationsOfPayment(paymentId: string) {
  return supplierPaymentAllocationRows.filter(
    (row) => row.paymentId === paymentId,
  );
}

function decorateSupplierPayment(row: FakeSupplierPaymentRow) {
  const partner = partnerRows.find(
    (candidate) =>
      candidate.id === row.supplierId && candidate.companyId === row.companyId,
  );
  const allocations = allocationsOfPayment(row.id);
  return {
    ...row,
    supplier: partner
      ? { id: partner.id, name: partner.name, code: partner.code }
      : null,
    createdBy: userName(row.createdById),
    postedBy: userName(row.postedById),
    voidedBy: userName(row.voidedById),
    allocations,
    _count: { allocations: allocations.length },
  };
}

function documentUniqueViolation(
  rows: readonly { companyId: string }[],
  companyId: unknown,
  fields: Record<string, unknown>,
): boolean {
  return rows.some(
    (row) =>
      row.companyId === companyId &&
      Object.entries(fields).every(
        ([key, value]) =>
          value != null &&
          (row as Record<string, unknown>)[key] === value,
      ),
  );
}

const expenseDelegate = {
  async findFirst(args: { where?: Where; orderBy?: unknown; select?: unknown } = {}) {
    const matched = sortByFields(
      expenseRows.filter((row) => matchWhere(row as never, args.where)),
      args.orderBy,
    );
    const row = matched[0];
    return row ? decorateExpense(row) : null;
  },
  async findMany(
    args: {
      where?: Where;
      orderBy?: unknown;
      skip?: number;
      take?: number;
      select?: unknown;
    } = {},
  ) {
    let matched = sortByFields(
      expenseRows.filter((row) => matchWhere(row as never, args.where)),
      args.orderBy,
    );
    if (args.skip) matched = matched.slice(args.skip);
    if (args.take !== undefined) matched = matched.slice(0, args.take);
    return matched.map(decorateExpense);
  },
  async count(args: { where?: Where } = {}) {
    return expenseRows.filter((row) =>
      matchWhere(row as never, args.where),
    ).length;
  },
  async aggregate(args: { where?: Where; _sum?: Record<string, boolean> } = {}) {
    const matched = expenseRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    const sum = matched.reduce(
      (acc, row) => acc.add(row.amount),
      new Prisma.Decimal(0),
    );
    return { _count: { _all: matched.length }, _sum: { amount: sum } };
  },
  async create(args: { data: Record<string, unknown> }) {
    const data = args.data;
    if (
      documentUniqueViolation(expenseRows, data.companyId, {
        expenseNumber: data.expenseNumber,
      }) ||
      documentUniqueViolation(expenseRows, data.companyId, {
        clientRequestId: data.clientRequestId,
      })
    ) {
      throw p2002();
    }
    const now = new Date();
    const row: FakeExpenseRow = {
      id: crypto.randomUUID(),
      companyId: "",
      expenseNumber: "",
      expenseAccountId: "",
      expenseDate: now,
      amount: new Prisma.Decimal(0),
      description: "",
      reference: null,
      memo: null,
      paymentMethod: "CASH",
      status: "DRAFT",
      clientRequestId: null,
      postedAt: null,
      postedById: null,
      voidedAt: null,
      voidedById: null,
      voidReason: null,
      createdById: "",
      createdAt: now,
      updatedAt: now,
      ...data,
    } as FakeExpenseRow;
    expenseRows.push(row);
    return decorateExpense(row);
  },
  async update(args: { where?: Where; data: Record<string, unknown> }) {
    const row = expenseRows.find((candidate) =>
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
    return decorateExpense(row);
  },
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    const matched = expenseRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      Object.assign(row, args.data, { updatedAt: new Date() });
    }
    return { count: matched.length };
  },
};

function createAllocations(
  paymentId: string,
  companyId: string,
  nested: { create?: Record<string, unknown>[] } | undefined,
) {
  const now = new Date();
  for (const data of nested?.create ?? []) {
    supplierPaymentAllocationRows.push({
      id: crypto.randomUUID(),
      companyId: String(data.companyId ?? companyId),
      paymentId,
      receiptId: String(data.receiptId),
      amount: data.amount as Prisma.Decimal,
      createdAt: now,
      updatedAt: now,
    });
  }
}

const supplierPaymentDelegate = {
  async findFirst(args: { where?: Where; orderBy?: unknown } = {}) {
    const matched = sortByFields(
      supplierPaymentRows.filter((row) =>
        matchWhere(row as never, args.where),
      ),
      args.orderBy,
    );
    const row = matched[0];
    return row ? decorateSupplierPayment(row) : null;
  },
  async findMany(
    args: {
      where?: Where;
      orderBy?: unknown;
      skip?: number;
      take?: number;
      select?: unknown;
    } = {},
  ) {
    let matched = sortByFields(
      supplierPaymentRows.filter((row) =>
        matchWhere(row as never, args.where),
      ),
      args.orderBy,
    );
    if (args.skip) matched = matched.slice(args.skip);
    if (args.take !== undefined) matched = matched.slice(0, args.take);
    return matched.map(decorateSupplierPayment);
  },
  async count(args: { where?: Where } = {}) {
    return supplierPaymentRows.filter((row) =>
      matchWhere(row as never, args.where),
    ).length;
  },
  async aggregate(args: { where?: Where } = {}) {
    const matched = supplierPaymentRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    const sum = matched.reduce(
      (acc, row) => acc.add(row.amount),
      new Prisma.Decimal(0),
    );
    return { _count: { _all: matched.length }, _sum: { amount: sum } };
  },
  async create(args: { data: Record<string, unknown> }) {
    const data = args.data;
    if (
      documentUniqueViolation(supplierPaymentRows, data.companyId, {
        paymentNumber: data.paymentNumber,
      }) ||
      documentUniqueViolation(supplierPaymentRows, data.companyId, {
        clientRequestId: data.clientRequestId,
      })
    ) {
      throw p2002();
    }
    const now = new Date();
    const { allocations, ...rest } = data;
    const row: FakeSupplierPaymentRow = {
      id: crypto.randomUUID(),
      companyId: "",
      paymentNumber: "",
      supplierId: "",
      paymentDate: now,
      amount: new Prisma.Decimal(0),
      paymentMethod: "CASH",
      reference: null,
      memo: null,
      status: "DRAFT",
      clientRequestId: null,
      postedAt: null,
      postedById: null,
      voidedAt: null,
      voidedById: null,
      voidReason: null,
      createdById: "",
      createdAt: now,
      updatedAt: now,
      ...rest,
    } as FakeSupplierPaymentRow;
    supplierPaymentRows.push(row);
    createAllocations(
      row.id,
      row.companyId,
      allocations as { create?: Record<string, unknown>[] },
    );
    return decorateSupplierPayment(row);
  },
  async update(args: { where?: Where; data: Record<string, unknown> }) {
    const row = supplierPaymentRows.find((candidate) =>
      matchWhere(candidate as never, args.where),
    );
    if (!row) {
      const error = new Error("Record to update not found.") as Error & {
        code?: string;
      };
      error.code = "P2025";
      throw error;
    }
    const { allocations, ...rest } = args.data;
    Object.assign(row, rest, { updatedAt: new Date() });
    if (allocations) {
      createAllocations(
        row.id,
        row.companyId,
        allocations as { create?: Record<string, unknown>[] },
      );
    }
    return decorateSupplierPayment(row);
  },
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    const matched = supplierPaymentRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      Object.assign(row, args.data, { updatedAt: new Date() });
    }
    return { count: matched.length };
  },
};

function allocationMatchesWhere(
  row: FakeSupplierPaymentAllocationRow,
  where: Where | undefined,
): boolean {
  if (!where) return true;
  const { payment, ...rest } = where;
  if (!matchWhere(row as never, rest)) return false;
  if (payment === undefined) return true;
  const condition = (payment as { is?: Where })?.is;
  if (!condition) return true;
  const paymentRow = supplierPaymentRows.find(
    (candidate) => candidate.id === row.paymentId,
  );
  if (!paymentRow) return false;
  return matchWhere(paymentRow as never, condition);
}

const supplierPaymentAllocationDelegate = {
  async findMany(args: { where?: Where } = {}) {
    return supplierPaymentAllocationRows.filter((row) =>
      allocationMatchesWhere(row, args.where),
    );
  },
  async findFirst(args: { where?: Where } = {}) {
    return (
      supplierPaymentAllocationRows.find((row) =>
        allocationMatchesWhere(row, args.where),
      ) ?? null
    );
  },
  async count(args: { where?: Where } = {}) {
    return supplierPaymentAllocationRows.filter((row) =>
      allocationMatchesWhere(row, args.where),
    ).length;
  },
  async create(args: { data: Record<string, unknown> }) {
    const now = new Date();
    const row: FakeSupplierPaymentAllocationRow = {
      id: crypto.randomUUID(),
      companyId: "",
      paymentId: "",
      receiptId: "",
      amount: new Prisma.Decimal(0),
      createdAt: now,
      updatedAt: now,
      ...args.data,
    } as FakeSupplierPaymentAllocationRow;
    supplierPaymentAllocationRows.push(row);
    return row;
  },
  async deleteMany(args: { where?: Where } = {}) {
    const matched = supplierPaymentAllocationRows.filter((row) =>
      allocationMatchesWhere(row, args.where),
    );
    for (const row of matched) {
      supplierPaymentAllocationRows.splice(
        supplierPaymentAllocationRows.indexOf(row),
        1,
      );
    }
    return { count: matched.length };
  },
};

const accountDelegate = {
  async findFirst(args: { where?: Where } = {}) {
    return accountRows.find((row) => matchWhere(row as never, args.where)) ?? null;
  },
  async findMany(args: { where?: Where; orderBy?: unknown } = {}) {
    let matched = accountRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    const specs = Array.isArray(args.orderBy)
      ? args.orderBy
      : args.orderBy
        ? [args.orderBy]
        : [];
    for (const spec of [...specs].reverse()) {
      const entry = spec as Record<string, string>;
      const [field, direction] = Object.entries(entry)[0] ?? [];
      if (!field) continue;
      matched = [...matched].sort((a, b) => {
        const av = (a as never as Record<string, unknown>)[field];
        const bv = (b as never as Record<string, unknown>)[field];
        const cmp =
          av instanceof Date && bv instanceof Date
            ? av.getTime() - bv.getTime()
            : String(av ?? "").localeCompare(String(bv ?? ""));
        return direction === "desc" ? -cmp : cmp;
      });
    }
    return matched;
  },
};

function decorateOpeningBalance(row: FakeOpeningBalanceRow) {
  return {
    ...row,
    lines: openingBalanceLineRows.filter(
      (line) =>
        line.openingBalanceId === row.id && line.companyId === row.companyId,
    ),
    createdBy: null,
    postedBy: null,
    voidedBy: null,
  };
}

const openingBalanceDelegate = {
  async findFirst(args: { where?: Where; orderBy?: unknown } = {}) {
    const matched = openingBalanceRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    const sorted = sortJournalEntries(
      matched as unknown as FakeJournalEntryRow[],
      args.orderBy,
    ) as unknown as FakeOpeningBalanceRow[];
    const row = sorted[0];
    return row ? decorateOpeningBalance(row) : null;
  },
  async findMany(args: { where?: Where; orderBy?: unknown } = {}) {
    let matched = openingBalanceRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    matched = sortJournalEntries(
      matched as unknown as FakeJournalEntryRow[],
      args.orderBy,
    ) as unknown as FakeOpeningBalanceRow[];
    return matched.map((row) => decorateOpeningBalance(row));
  },
  async create(args: {
    data: Record<string, unknown> & {
      lines?: { create?: Record<string, unknown>[] };
    };
  }) {
    const data = args.data;
    const duplicate = openingBalanceRows.some(
      (row) =>
        row.companyId === data.companyId &&
        (row.balanceNumber === data.balanceNumber ||
          (data.clientRequestId != null &&
            row.clientRequestId === data.clientRequestId)),
    );
    if (duplicate) throw p2002();

    const now = new Date();
    const row: FakeOpeningBalanceRow = {
      id: crypto.randomUUID(),
      companyId: data.companyId as string,
      balanceNumber: data.balanceNumber as string,
      effectiveDate: data.effectiveDate as Date,
      memo: (data.memo as string | null) ?? null,
      status: (data.status as string) ?? "DRAFT",
      clientRequestId: (data.clientRequestId as string | null) ?? null,
      postedAt: null,
      postedById: null,
      voidedAt: null,
      voidedById: null,
      voidReason: null,
      createdById: data.createdById as string,
      createdAt: now,
      updatedAt: now,
    };
    openingBalanceRows.push(row);

    for (const lineData of data.lines?.create ?? []) {
      openingBalanceLineRows.push({
        id: crypto.randomUUID(),
        companyId: (lineData.companyId as string) ?? row.companyId,
        openingBalanceId: row.id,
        accountId: lineData.accountId as string,
        debit: lineData.debit as Prisma.Decimal,
        credit: lineData.credit as Prisma.Decimal,
        createdAt: now,
        updatedAt: now,
      });
    }
    return decorateOpeningBalance(row);
  },
  async update(args: { where: Where; data: Record<string, unknown> }) {
    const row = openingBalanceRows.find((row) =>
      matchWhere(row as never, args.where),
    );
    if (!row) {
      const error = new Error("Record to update not found.") as Error & {
        code?: string;
      };
      error.code = "P2025";
      throw error;
    }
    const nested = args.data.lines as
      | { create?: Record<string, unknown>[] }
      | undefined;
    const rest = { ...args.data };
    delete rest.lines;
    Object.assign(row, rest, { updatedAt: new Date() });
    if (nested?.create) {
      const now = new Date();
      for (const lineData of nested.create) {
        openingBalanceLineRows.push({
          id: crypto.randomUUID(),
          companyId: (lineData.companyId as string) ?? row.companyId,
          openingBalanceId: row.id,
          accountId: lineData.accountId as string,
          debit: lineData.debit as Prisma.Decimal,
          credit: lineData.credit as Prisma.Decimal,
          createdAt: now,
          updatedAt: now,
        });
      }
    }
    return decorateOpeningBalance(row);
  },
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    const matched = openingBalanceRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      Object.assign(row, args.data, { updatedAt: new Date() });
    }
    return { count: matched.length };
  },
};

const openingBalanceLineDelegate = {
  async deleteMany(args: { where?: Where } = {}) {
    const matched = openingBalanceLineRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      openingBalanceLineRows.splice(openingBalanceLineRows.indexOf(row), 1);
    }
    return { count: matched.length };
  },
};

const statementMappingDelegate = {
  async findMany(args: { where?: Where } = {}) {
    return statementMappingRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
  },
  async deleteMany(args: { where?: Where } = {}) {
    const matched = statementMappingRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      statementMappingRows.splice(statementMappingRows.indexOf(row), 1);
    }
    return { count: matched.length };
  },
  async createMany(args: { data: Record<string, unknown>[] }) {
    for (const data of args.data) {
      statementMappingRows.push({
        id: `fsmap-${++idCounter}`,
        companyId: data.companyId as string,
        accountId: data.accountId as string,
        statementLine: data.statementLine as string,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }
    return { count: args.data.length };
  },
};

const statementNoteDelegate = {
  async findMany(args: { where?: Where } = {}) {
    return statementNoteRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
  },
  async findFirst(args: { where?: Where } = {}) {
    return (
      statementNoteRows.find((row) => matchWhere(row as never, args.where)) ??
      null
    );
  },
  async create(args: { data: Record<string, unknown> }) {
    const row: FakeStatementNoteRow = {
      id: `fsnote-${++idCounter}`,
      companyId: "",
      sectionKey: "",
      title: "",
      content: "",
      updatedById: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...args.data,
    } as FakeStatementNoteRow;
    statementNoteRows.push(row);
    return row;
  },
  async update(args: {
    where: { id: string };
    data: Record<string, unknown>;
  }) {
    const row = statementNoteRows.find((r) => r.id === args.where.id);
    if (!row) throw new Error("note not found");
    Object.assign(row, args.data, { updatedAt: new Date() });
    return row;
  },
};

// --- Step 11 tax tables (minimal in-memory delegates) -----------------------
export type TaxRow = { id: string } & Record<string, unknown>;
export const companyTaxProfileRows: TaxRow[] = [];
export const taxRuleRowsFake: TaxRow[] = [];
export const taxAccountMappingRows: TaxRow[] = [];
export const taxAssessmentRows: TaxRow[] = [];
export const taxSettlementRows: TaxRow[] = [];
export const employeeTaxProfileRows: TaxRow[] = [];
export const payrollRunRows: TaxRow[] = [];
export const payrollLineRows: TaxRow[] = [];
export const taxWithholdingRows: TaxRow[] = [];
export const saleInvoiceRows: TaxRow[] = [];
export const invoiceDocumentVersionRows: TaxRow[] = [];
export const invoiceNumberCounterRows: TaxRow[] = [];
export const documentAnchorRows: TaxRow[] = [];

const companyTaxProfileDelegate = makeRowsDelegate(companyTaxProfileRows, () => ({
  companyId: "", legalForm: null, npwp: null, pkpStatus: false,
  pkpEffectiveDate: null, fiscalYearNote: null, pphFinalRegime: null,
  pphFinalEntityType: null, pphFinalRegistrationDate: null,
  pphFinalExternalTurnoverConfirmed: false,
  pphFinalExternalTurnoverYtd: null, pphFinalSpouseTurnoverYtd: null,
  pphFinalNotes: null, isActive: true,
  createdAt: new Date(), updatedAt: new Date(),
}));

const taxRuleDelegate = makeRowsDelegate(taxRuleRowsFake, () => ({
  ruleKey: "", version: "", taxType: "", objectKey: "", rate: null,
  dppMethod: null, dppFactor: null, formula: null,
  effectiveFrom: new Date(), effectiveTo: null, legalBasis: "",
  articleRef: null, sourceUrl: null, isActive: true, createdAt: new Date(),
}));

const taxAccountMappingDelegate = {
  ...makeRowsDelegate(taxAccountMappingRows, () => ({
    companyId: "", purpose: "", accountId: "",
    createdAt: new Date(), updatedAt: new Date(),
  })),
  async upsert(args: {
    where: { companyId_purpose: { companyId: string; purpose: string } };
    create: Record<string, unknown>;
    update: Record<string, unknown>;
  }) {
    const { companyId, purpose } = args.where.companyId_purpose;
    let row = taxAccountMappingRows.find(
      (r) => r.companyId === companyId && r.purpose === purpose,
    );
    if (!row) {
      row = { id: `taxmap-${++idCounter}`, createdAt: new Date(), updatedAt: new Date(), ...args.create } as TaxRow;
      taxAccountMappingRows.push(row);
      return row;
    }
    Object.assign(row, args.update, { updatedAt: new Date() });
    return row;
  },
};

const taxAssessmentDelegate = {
  ...makeRowsDelegate(taxAssessmentRows, () => ({
    companyId: "", taxType: "", period: "", status: "DRAFT",
    taxableBase: new Prisma.Decimal(0), taxAmount: new Prisma.Decimal(0),
    details: null, ruleVersion: null, journalEntryId: null,
    assessedById: null, assessedAt: null, voidedAt: null, voidedById: null,
    voidReason: null, createdAt: new Date(), updatedAt: new Date(),
  })),
  async findFirst(args: { where?: Where; orderBy?: unknown; select?: unknown } = {}) {
    const matched = taxAssessmentRows.filter((row) => matchWhere(row as never, args.where));
    const clauses = Array.isArray(args.orderBy) ? args.orderBy : args.orderBy ? [args.orderBy] : [];
    matched.sort((a, b) => {
      for (const clause of clauses as Record<string, string>[]) {
        const [field, direction] = Object.entries(clause)[0] ?? [];
        if (!field) continue;
        const av = String(a[field] ?? "");
        const bv = String(b[field] ?? "");
        const cmp = av.localeCompare(bv);
        if (cmp !== 0) return direction === "desc" ? -cmp : cmp;
      }
      return 0;
    });
    return matched[0] ?? null;
  },
  async aggregate(args: { where?: Where; _sum?: Record<string, boolean> } = {}) {
    const matched = taxAssessmentRows.filter((row) => matchWhere(row as never, args.where));
    const sums: Record<string, Prisma.Decimal | null> = {};
    for (const key of Object.keys(args._sum ?? {})) {
      sums[key] = matched.reduce(
        (acc, row) => acc.add((row[key] as Prisma.Decimal) ?? 0),
        new Prisma.Decimal(0),
      );
    }
    return { _sum: sums };
  },
  async groupBy(args: { by: string[]; where?: Where; _sum?: Record<string, boolean> }) {
    const matched = taxAssessmentRows.filter((row) => matchWhere(row as never, args.where));
    const groups = new Map<string, Record<string, unknown>>();
    for (const row of matched) {
      const key = args.by.map((b) => String(row[b])).join("|");
      let g = groups.get(key);
      if (!g) {
        g = { ...Object.fromEntries(args.by.map((b) => [b, row[b]])), _sum: {} as Record<string, Prisma.Decimal> };
        groups.set(key, g);
      }
      for (const field of Object.keys(args._sum ?? {})) {
        const cur = (g._sum as Record<string, Prisma.Decimal>)[field] ?? new Prisma.Decimal(0);
        (g._sum as Record<string, Prisma.Decimal>)[field] = cur.add((row[field] as Prisma.Decimal) ?? 0);
      }
    }
    return [...groups.values()];
  },
};

const taxSettlementBaseDelegate = makeRowsDelegate(taxSettlementRows, () => ({
  companyId: "", taxType: "", period: "", amount: new Prisma.Decimal(0),
  paidAt: new Date(), billingCode: null, evidenceRef: null,
  cashAccountId: "", journalEntryId: null, clientRequestId: null,
  createdById: "", createdAt: new Date(),
}));

const taxSettlementDelegate = {
  ...taxSettlementBaseDelegate,
  async create(args: { data: Record<string, unknown> }) {
    // Mirrors @@unique([companyId, clientRequestId]) — idempotency key.
    const data = args.data;
    if (data.clientRequestId != null) {
      const dup = taxSettlementRows.find(
        (row) =>
          row.companyId === data.companyId &&
          row.clientRequestId === data.clientRequestId,
      );
      if (dup) throw p2002();
    }
    return taxSettlementBaseDelegate.create(args);
  },
  async aggregate(args: { where?: Where; _sum?: Record<string, boolean> } = {}) {
    const matched = taxSettlementRows.filter((row) => matchWhere(row as never, args.where));
    const sums: Record<string, Prisma.Decimal | null> = {};
    for (const key of Object.keys(args._sum ?? {})) {
      sums[key] = matched.reduce(
        (acc, row) => acc.add((row[key] as Prisma.Decimal) ?? 0),
        new Prisma.Decimal(0),
      );
    }
    return { _sum: sums };
  },
  async groupBy(args: { by: string[]; where?: Where; _sum?: Record<string, boolean> }) {
    const matched = taxSettlementRows.filter((row) => matchWhere(row as never, args.where));
    const groups = new Map<string, Record<string, unknown>>();
    for (const row of matched) {
      const key = args.by.map((b) => String(row[b])).join("|");
      let g = groups.get(key);
      if (!g) {
        g = { ...Object.fromEntries(args.by.map((b) => [b, row[b]])), _sum: {} as Record<string, Prisma.Decimal> };
        groups.set(key, g);
      }
      for (const field of Object.keys(args._sum ?? {})) {
        const cur = (g._sum as Record<string, Prisma.Decimal>)[field] ?? new Prisma.Decimal(0);
        (g._sum as Record<string, Prisma.Decimal>)[field] = cur.add((row[field] as Prisma.Decimal) ?? 0);
      }
    }
    return [...groups.values()];
  },
};

const employeeTaxProfileDelegate = makeRowsDelegate(employeeTaxProfileRows, () => ({
  companyId: "", fullName: "", npwp: null, identityNumber: null,
  ptkpStatus: "TK0", recipientType: "PERMANENT", isActive: true,
  effectiveFrom: null, effectiveTo: null, createdById: "",
  createdAt: new Date(), updatedAt: new Date(),
}));

const payrollRunDelegate = makeRowsDelegate(payrollRunRows, () => ({
  companyId: "", period: "", status: "DRAFT",
  totalGross: new Prisma.Decimal(0), totalTax: new Prisma.Decimal(0),
  totalNet: new Prisma.Decimal(0), method: "TER_MONTHLY", journalEntryId: null,
  notes: null, clientRequestId: null, postedById: null, postedAt: null,
  voidedAt: null, voidedById: null, voidReason: null,
  createdById: "", createdAt: new Date(), updatedAt: new Date(),
}));

const payrollLineDelegate = {
  ...makeRowsDelegate(payrollLineRows, () => ({
    companyId: "", payrollRunId: "", employeeId: "", employeeName: "",
    grossAmount: new Prisma.Decimal(0), taxableIncome: new Prisma.Decimal(0),
    pph21Amount: new Prisma.Decimal(0), netAmount: new Prisma.Decimal(0),
    ptkpStatus: null, pensionContribution: new Prisma.Decimal(0),
    terCategory: null, calculationMethod: "", ruleVersion: null, details: null,
    createdAt: new Date(),
  })),
  async createMany(args: { data: Record<string, unknown>[] }) {
    for (const data of args.data) {
      payrollLineRows.push({
        id: `payline-${++idCounter}`,
        createdAt: new Date(),
        ...data,
      } as TaxRow);
    }
    return { count: args.data.length };
  },
};

const taxWithholdingDelegate = makeRowsDelegate(taxWithholdingRows, () => ({
  companyId: "", taxType: "", sourceType: "", sourceId: "", partnerId: null,
  objectKey: "", baseAmount: new Prisma.Decimal(0), rate: new Prisma.Decimal(0),
  taxAmount: new Prisma.Decimal(0), period: "", status: "POSTED",
  ruleVersion: null, journalEntryId: null, createdById: "", createdAt: new Date(),
}));

const journalEntryLineDelegate = {
  async findMany(args: {
    where?: {
      companyId?: string;
      accountId?: string;
      journalEntry?: {
        companyId?: string;
        entryDate?: { gte?: Date; lte?: Date };
      };
    };
  } = {}) {
    const where = args.where ?? {};
    const jeWhere = where.journalEntry ?? {};
    const jeDate = jeWhere.entryDate ?? {};
    return journalEntryLineRows
      .filter((line) => {
        if (where.companyId && line.companyId !== where.companyId) return false;
        if (where.accountId && line.accountId !== where.accountId) return false;
        const entry = journalEntryRows.find(
          (row) => row.id === line.journalEntryId && row.companyId === line.companyId,
        );
        if (!entry) return false;
        if (jeWhere.companyId && entry.companyId !== jeWhere.companyId) return false;
        if (jeDate.gte && entry.entryDate < jeDate.gte) return false;
        if (jeDate.lte && entry.entryDate > jeDate.lte) return false;
        return true;
      })
      .map((line) => {
        const entry = journalEntryRows.find(
          (row) => row.id === line.journalEntryId && row.companyId === line.companyId,
        )!;
        return {
          ...line,
          journalEntry: {
            entryNumber: entry.entryNumber,
            entryDate: entry.entryDate,
            sourceType: entry.sourceType,
            sourceId: entry.sourceId,
            description: entry.description,
            createdAt: entry.createdAt,
            createdBy: null,
          },
        };
      });
  },
};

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
  journalEntry: typeof journalEntryDelegate;
  accountMapping: typeof accountMappingDelegate;
  account: typeof accountDelegate;
  auditLog: typeof auditLogDelegate;
  stockOpnameSession: typeof stockOpnameSessionDelegate;
  stockOpnameLine: typeof stockOpnameLineDelegate;
  expense: typeof expenseDelegate;
  supplierPayment: typeof supplierPaymentDelegate;
  supplierPaymentAllocation: typeof supplierPaymentAllocationDelegate;
  openingBalance: typeof openingBalanceDelegate;
  openingBalanceLine: typeof openingBalanceLineDelegate;
  financialStatementAccountMapping: typeof statementMappingDelegate;
  financialStatementNote: typeof statementNoteDelegate;
  journalEntryLine: typeof journalEntryLineDelegate;
  companyTaxProfile: typeof companyTaxProfileDelegate;
  taxRule: typeof taxRuleDelegate;
  taxAccountMapping: typeof taxAccountMappingDelegate;
  taxAssessment: typeof taxAssessmentDelegate;
  taxSettlement: typeof taxSettlementDelegate;
  employeeTaxProfile: typeof employeeTaxProfileDelegate;
  payrollRun: typeof payrollRunDelegate;
  payrollLine: typeof payrollLineDelegate;
  taxWithholding: typeof taxWithholdingDelegate;
  saleInvoice: typeof saleInvoiceDelegate;
  invoiceDocumentVersion: typeof invoiceDocumentVersionDelegate;
  invoiceNumberCounter: typeof invoiceNumberCounterDelegate;
  documentAnchor: Delegate;
  fixedAsset: Delegate;
  fixedAssetDepreciation: Delegate;
  userBranchAccess: Delegate;
  user: Delegate;
  branch: Delegate;
  businessPartner: (typeof fakePartnerPrisma)["businessPartner"];
  category: Delegate;
  $queryRaw(..._args: unknown[]): Promise<unknown[]>;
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
    journalEntryRows,
    journalEntryLineRows,
    accountMappingRows,
    accountRows,
    auditLogRows,
    stockOpnameSessionRows,
    stockOpnameLineRows,
    expenseRows,
    supplierPaymentRows,
    supplierPaymentAllocationRows,
    openingBalanceRows,
    openingBalanceLineRows,
    statementMappingRows,
    statementNoteRows,
    companyTaxProfileRows,
    taxRuleRowsFake,
    taxAccountMappingRows,
    taxAssessmentRows,
    taxSettlementRows,
    employeeTaxProfileRows,
    payrollRunRows,
    payrollLineRows,
    taxWithholdingRows,
    saleInvoiceRows,
    invoiceDocumentVersionRows,
    invoiceNumberCounterRows,
    documentAnchorRows,
    fixedAssetRows,
    fixedAssetDepreciationRows,
    userBranchAccessRows,
    userRows,
    branchRows,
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
    journalEntryRows,
    journalEntryLineRows,
    accountMappingRows,
    accountRows,
    auditLogRows,
    stockOpnameSessionRows,
    stockOpnameLineRows,
    expenseRows,
    supplierPaymentRows,
    supplierPaymentAllocationRows,
    openingBalanceRows,
    openingBalanceLineRows,
    statementMappingRows,
    statementNoteRows,
    companyTaxProfileRows,
    taxRuleRowsFake,
    taxAccountMappingRows,
    taxAssessmentRows,
    taxSettlementRows,
    employeeTaxProfileRows,
    payrollRunRows,
    payrollLineRows,
    taxWithholdingRows,
    saleInvoiceRows,
    invoiceDocumentVersionRows,
    invoiceNumberCounterRows,
    documentAnchorRows,
    fixedAssetRows,
    fixedAssetDepreciationRows,
    userBranchAccessRows,
    userRows,
    branchRows,
    warehouseRows,
  ];
  targets.forEach((rows, index) => {
    rows.length = 0;
    rows.push(...(snapshot[index] as never[]));
  });
}

const fixedAssetDelegate = {
  async findFirst(args: { where?: Where; orderBy?: unknown } = {}) {
    const matched = sortByFields(
      fixedAssetRows.filter((row) => matchWhere(row as never, args.where)),
      args.orderBy,
    );
    return matched[0] ?? null;
  },
  async findMany(
    args: {
      where?: Where;
      orderBy?: unknown;
      skip?: number;
      take?: number;
    } = {},
  ) {
    let matched = sortByFields(
      fixedAssetRows.filter((row) => matchWhere(row as never, args.where)),
      args.orderBy,
    );
    if (args.skip) matched = matched.slice(args.skip);
    if (args.take !== undefined) matched = matched.slice(0, args.take);
    return matched;
  },
  async create(args: { data: Record<string, unknown> }) {
    const data = args.data;
    if (
      documentUniqueViolation(fixedAssetRows, data.companyId, {
        code: data.code,
      })
    ) {
      throw p2002();
    }
    const now = new Date();
    const row: FakeFixedAssetRow = {
      id: crypto.randomUUID(),
      companyId: "",
      code: "",
      name: "",
      category: null,
      acquisitionDate: now,
      cost: new Prisma.Decimal(0),
      salvageValue: new Prisma.Decimal(0),
      usefulLifeMonths: 0,
      monthlyDepreciation: new Prisma.Decimal(0),
      accumulatedDepreciation: new Prisma.Decimal(0),
      status: "ACTIVE",
      method: "STRAIGHT_LINE",
      paymentMethod: null,
      onCredit: false,
      notes: null,
      disposedAt: null,
      disposalDate: null,
      disposalProceeds: null,
      createdById: "",
      createdAt: now,
      updatedAt: now,
      ...data,
    } as FakeFixedAssetRow;
    fixedAssetRows.push(row);
    return row;
  },
  async update(args: { where?: Where; data: Record<string, unknown> }) {
    const row = fixedAssetRows.find((candidate) =>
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
    return row;
  },
  async findUnique(args: { where?: Where }) {
    return (
      fixedAssetRows.find((row) => matchWhere(row as never, args.where)) ??
      null
    );
  },
  async count(args: { where?: Where } = {}) {
    return fixedAssetRows.filter((row) =>
      matchWhere(row as never, args.where),
    ).length;
  },
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    const matched = fixedAssetRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      Object.assign(row, args.data, { updatedAt: new Date() });
    }
    return { count: matched.length };
  },
};

const fixedAssetDepreciationDelegate = {
  async findFirst(args: { where?: Where } = {}) {
    const matched = fixedAssetDepreciationRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    return matched[0] ?? null;
  },
  async findMany(
    args: {
      where?: Where;
      orderBy?: unknown;
      skip?: number;
      take?: number;
    } = {},
  ) {
    let matched = sortByFields(
      fixedAssetDepreciationRows.filter((row) =>
        matchWhere(row as never, args.where),
      ),
      args.orderBy,
    );
    if (args.skip) matched = matched.slice(args.skip);
    if (args.take !== undefined) matched = matched.slice(0, args.take);
    return matched;
  },
  async create(args: { data: Record<string, unknown> }) {
    const data = args.data;
    if (
      documentUniqueViolation(
        fixedAssetDepreciationRows,
        data.companyId,
        { fixedAssetId: data.fixedAssetId, periodMonth: data.periodMonth },
      )
    ) {
      throw p2002();
    }
    const row: FakeFixedAssetDepreciationRow = {
      id: crypto.randomUUID(),
      companyId: "",
      fixedAssetId: "",
      periodMonth: "",
      amount: new Prisma.Decimal(0),
      entryDate: new Date(),
      postedById: "",
      createdAt: new Date(),
      ...data,
    } as FakeFixedAssetDepreciationRow;
    fixedAssetDepreciationRows.push(row);
    return row;
  },
  async findUnique(args: { where?: Where }) {
    return (
      fixedAssetDepreciationRows.find((row) =>
        matchWhere(row as never, args.where),
      ) ?? null
    );
  },
  async count(args: { where?: Where } = {}) {
    return fixedAssetDepreciationRows.filter((row) =>
      matchWhere(row as never, args.where),
    ).length;
  },
  async update(args: { where?: Where; data: Record<string, unknown> }) {
    const row = fixedAssetDepreciationRows.find((candidate) =>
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
    const matched = fixedAssetDepreciationRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) Object.assign(row, args.data);
    return { count: matched.length };
  },
};

const userDelegate = {
  async findUnique(args: { where?: Where; select?: unknown } = {}) {
    return (
      userRows.find((row) => matchWhere(row as never, args.where)) ?? null
    );
  },
  async findFirst(args: { where?: Where; select?: unknown } = {}) {
    return (
      userRows.find((row) => matchWhere(row as never, args.where)) ?? null
    );
  },
  async findMany(args: { where?: Where } = {}) {
    return userRows.filter((row) => matchWhere(row as never, args.where));
  },
  async count(args: { where?: Where } = {}) {
    return userRows.filter((row) => matchWhere(row as never, args.where))
      .length;
  },
  async create(args: { data: Record<string, unknown> }) {
    const now = new Date();
    const row: FakeUserRow = {
      id: crypto.randomUUID(),
      companyId: "",
      fullName: "",
      email: "",
      passwordHash: "",
      role: "CASHIER",
      isActive: true,
      defaultBranchId: null,
      createdAt: now,
      updatedAt: now,
      ...args.data,
    } as FakeUserRow;
    userRows.push(row);
    return row;
  },
  async update(args: { where?: Where; data: Record<string, unknown> }) {
    const row = userRows.find((candidate) =>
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
    return row;
  },
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    const matched = userRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      Object.assign(row, args.data, { updatedAt: new Date() });
    }
    return { count: matched.length };
  },
};

const branchDelegate = {
  async findFirst(args: { where?: Where; orderBy?: unknown } = {}) {
    const matched = sortByFields(
      branchRows.filter((row) => matchWhere(row as never, args.where)),
      args.orderBy,
    );
    return matched[0] ?? null;
  },
  async findMany(
    args: { where?: Where; orderBy?: unknown; skip?: number; take?: number } = {},
  ) {
    let matched = sortByFields(
      branchRows.filter((row) => matchWhere(row as never, args.where)),
      args.orderBy,
    );
    if (args.skip) matched = matched.slice(args.skip);
    if (args.take !== undefined) matched = matched.slice(0, args.take);
    return matched;
  },
  async findUnique(args: { where?: Where }) {
    return branchRows.find((row) => matchWhere(row as never, args.where)) ?? null;
  },
  async count(args: { where?: Where } = {}) {
    return branchRows.filter((row) => matchWhere(row as never, args.where)).length;
  },
  async create(args: { data: Record<string, unknown> }) {
    const now = new Date();
    const row: FakeBranchRow = {
      id: crypto.randomUUID(),
      companyId: "",
      code: "",
      name: "",
      status: "ACTIVE",
      address: null,
      timezone: "Asia/Jakarta",
      createdAt: now,
      updatedAt: now,
      ...args.data,
    } as FakeBranchRow;
    branchRows.push(row);
    return row;
  },
  async update(args: { where?: Where; data: Record<string, unknown> }) {
    const row = branchRows.find((candidate) =>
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
    return row;
  },
  async updateMany(args: { where?: Where; data: Record<string, unknown> }) {
    const matched = branchRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      Object.assign(row, args.data, { updatedAt: new Date() });
    }
    return { count: matched.length };
  },
};

const userBranchAccessDelegate = {
  async findFirst(args: { where?: Where } = {}) {
    return (
      userBranchAccessRows.find((row) =>
        matchWhere(row as never, args.where),
      ) ?? null
    );
  },
  async findMany(args: { where?: Where } = {}) {
    return userBranchAccessRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
  },
  async findUnique(args: { where?: Where }) {
    return (
      userBranchAccessRows.find((row) =>
        matchWhere(row as never, args.where),
      ) ?? null
    );
  },
  async count(args: { where?: Where } = {}) {
    return userBranchAccessRows.filter((row) =>
      matchWhere(row as never, args.where),
    ).length;
  },
  async create(args: { data: Record<string, unknown> }) {
    const row = {
      companyId: String(args.data.companyId ?? ""),
      userId: String(args.data.userId ?? ""),
      branchId: String(args.data.branchId ?? ""),
      createdAt: new Date(),
    };
    if (
      userBranchAccessRows.some(
        (existing) =>
          existing.companyId === row.companyId &&
          existing.userId === row.userId &&
          existing.branchId === row.branchId,
      )
    ) {
      const error = new Error("Unique constraint failed") as Error & {
        code?: string;
      };
      error.code = "P2002";
      throw error;
    }
    userBranchAccessRows.push(row);
    return row;
  },
  async delete(args: { where?: Where }) {
    const index = userBranchAccessRows.findIndex((row) =>
      matchWhere(row as never, args.where),
    );
    if (index === -1) {
      const error = new Error("Record to delete not found.") as Error & {
        code?: string;
      };
      error.code = "P2025";
      throw error;
    }
    return userBranchAccessRows.splice(index, 1)[0];
  },
  async deleteMany(args: { where?: Where } = {}) {
    const matched = userBranchAccessRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    for (const row of matched) {
      userBranchAccessRows.splice(userBranchAccessRows.indexOf(row), 1);
    }
    return { count: matched.length };
  },
  async update() {
    throw new Error("userBranchAccess.update is not supported by the fake");
  },
  async updateMany() {
    return { count: 0 };
  },
};

const saleInvoiceDelegate = makeRowsDelegate(saleInvoiceRows, () => ({
  companyId: "", saleId: "", invoiceNumber: "", createdById: "",
  createdAt: new Date(),
}));

const invoiceDocumentVersionDelegate = {
  ...makeRowsDelegate(invoiceDocumentVersionRows, () => ({
    invoiceId: "", companyId: "", version: 0, statusSnapshot: "COMPLETED",
    snapshotJson: {}, snapshotSha256: "", pdfSha256: "", storagePath: "",
    generatorVersion: "", createdById: "", createdAt: new Date(),
  })),
  async findFirst(args: { where?: Where; orderBy?: unknown } = {}) {
    const matched = invoiceDocumentVersionRows.filter((row) =>
      matchWhere(row as never, args.where),
    );
    const clauses = Array.isArray(args.orderBy) ? args.orderBy : args.orderBy ? [args.orderBy] : [];
    matched.sort((a, b) => {
      for (const clause of clauses as Record<string, string>[]) {
        const [field, direction] = Object.entries(clause)[0] ?? [];
        if (!field) continue;
        const av = a[field as keyof TaxRow];
        const bv = b[field as keyof TaxRow];
        const cmp =
          typeof av === "number" && typeof bv === "number"
            ? av - bv
            : String(av ?? "").localeCompare(String(bv ?? ""));
        if (cmp !== 0) return direction === "desc" ? -cmp : cmp;
      }
      return 0;
    });
    return matched[0] ?? null;
  },
};

const documentAnchorBaseDelegate = makeRowsDelegate(documentAnchorRows, () => ({
  companyId: "", documentVersionId: "", status: "CONFIRMED",
  provider: "OFFCHAIN_REGISTRY", chainId: "OFFCHAIN_REGISTRY",
  payloadHash: "", anchorTxHash: null, anchoredAt: new Date(),
  attempts: 1, lastError: null, createdAt: new Date(), updatedAt: new Date(),
}));

// Enforce the (company_id, document_version_id) unique constraint like the
// real database, throwing a genuine PrismaClientKnownRequestError so the
// service's P2002 race-recovery path is actually exercised in tests.
const documentAnchorDelegate: Delegate = {
  ...documentAnchorBaseDelegate,
  async create(args: { data: Record<string, unknown> }) {
    const { companyId, documentVersionId } = args.data;
    const duplicate = documentAnchorRows.some(
      (row) =>
        row.companyId === companyId && row.documentVersionId === documentVersionId,
    );
    if (duplicate) {
      throw new Prisma.PrismaClientKnownRequestError(
        "Unique constraint failed on document_anchors",
        { code: "P2002", clientVersion: "fake" },
      );
    }
    return documentAnchorBaseDelegate.create(args);
  },
};

const invoiceNumberCounterDelegate = {
  ...makeRowsDelegate(invoiceNumberCounterRows, () => ({
    companyId: "", period: "", lastNumber: 0,
  })),
  async upsert(args: {
    where: { companyId_period: { companyId: string; period: string } };
    create: Record<string, unknown>;
    update: Record<string, unknown>;
  }) {
    const { companyId, period } = args.where.companyId_period;
    let row = invoiceNumberCounterRows.find(
      (r) => r.companyId === companyId && r.period === period,
    );
    if (!row) {
      row = {
        id: `invcounter-${++idCounter}`,
        lastNumber: 0,
        ...args.create,
      } as TaxRow;
      invoiceNumberCounterRows.push(row);
      return row;
    }
    const increment = (args.update.lastNumber as { increment?: number } | undefined)?.increment;
    if (typeof increment === "number") {
      row.lastNumber = Number(row.lastNumber ?? 0) + increment;
    } else {
      Object.assign(row, args.update);
    }
    return row;
  },
};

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
  journalEntry: journalEntryDelegate,
  accountMapping: accountMappingDelegate,
  account: accountDelegate,
  auditLog: auditLogDelegate,
  stockOpnameSession: stockOpnameSessionDelegate,
  stockOpnameLine: stockOpnameLineDelegate,
  expense: expenseDelegate,
  supplierPayment: supplierPaymentDelegate,
  supplierPaymentAllocation: supplierPaymentAllocationDelegate,
  openingBalance: openingBalanceDelegate,
  openingBalanceLine: openingBalanceLineDelegate,
  financialStatementAccountMapping: statementMappingDelegate,
  financialStatementNote: statementNoteDelegate,
  journalEntryLine: journalEntryLineDelegate,
  companyTaxProfile: companyTaxProfileDelegate,
  taxRule: taxRuleDelegate,
  taxAccountMapping: taxAccountMappingDelegate,
  taxAssessment: taxAssessmentDelegate,
  taxSettlement: taxSettlementDelegate,
  employeeTaxProfile: employeeTaxProfileDelegate,
  payrollRun: payrollRunDelegate,
  payrollLine: payrollLineDelegate,
  taxWithholding: taxWithholdingDelegate,
  saleInvoice: saleInvoiceDelegate,
  invoiceDocumentVersion: invoiceDocumentVersionDelegate,
  invoiceNumberCounter: invoiceNumberCounterDelegate,
  documentAnchor: documentAnchorDelegate,
  fixedAsset: fixedAssetDelegate,
  fixedAssetDepreciation: fixedAssetDepreciationDelegate,
  userBranchAccess: userBranchAccessDelegate,
  user: userDelegate,
  branch: branchDelegate,
  async $queryRaw() {
    // Advisory locks are real no-ops in the in-memory fake.
    return [];
  },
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

export function makeAccount(
  overrides: Partial<FakeAccountRow> & { id: string; companyId: string },
): FakeAccountRow {
  const now = new Date("2026-01-01T00:00:00Z");
  return {
    code: overrides.id,
    name: `Akun ${overrides.id}`,
    type: "ASSET",
    parentId: null,
    isPostable: true,
    isActive: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function makeAccountMapping(
  overrides: Partial<FakeAccountMappingRow> & {
    companyId: string;
    purpose: string;
    accountId: string;
  },
): FakeAccountMappingRow {
  return {
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

export function makeJournalEntry(
  overrides: Partial<FakeJournalEntryRow> & {
    id: string;
    companyId: string;
    sourceType: string;
    sourceId: string;
  },
): FakeJournalEntryRow {
  const now = new Date("2026-01-02T00:00:00Z");
  return {
    entryNumber: `JRN-20260102-${overrides.id.slice(-4)}`,
    entryDate: new Date("2026-01-02T00:00:00Z"),
    description: "Jurnal uji",
    memo: null,
    status: "POSTED",
    reversesEntryId: null,
    createdById: "user-1",
    createdAt: now,
    ...overrides,
  };
}

export function makeJournalEntryLine(
  overrides: Partial<FakeJournalEntryLineRow> & {
    id: string;
    companyId: string;
    journalEntryId: string;
    accountId: string;
  },
): FakeJournalEntryLineRow {
  return {
    debit: new Prisma.Decimal(0),
    credit: new Prisma.Decimal(0),
    memo: null,
    createdAt: new Date("2026-01-02T00:00:00Z"),
    ...overrides,
  };
}

export const JOURNAL_TEST_ACCOUNTS = {
  CASH: "aaaaaaaa-0000-4000-8000-0000000000c1",
  REVENUE: "aaaaaaaa-0000-4000-8000-0000000000c2",
  COGS: "aaaaaaaa-0000-4000-8000-0000000000c3",
  INVENTORY: "aaaaaaaa-0000-4000-8000-0000000000c4",
  PAYABLE: "aaaaaaaa-0000-4000-8000-0000000000c5",
} as const;

/**
 * Default account chart + mappings covering every journal purpose, for
 * tests that exercise posting paths. Uses CASH_RECEIPT_DEFAULT as the
 * fallback receipt account (no per-method mappings).
 */
export function makeJournalSeed(companyId: string): {
  accounts: FakeAccountRow[];
  accountMappings: FakeAccountMappingRow[];
} {
  const defs: [string, string, string][] = [
    [JOURNAL_TEST_ACCOUNTS.CASH, "Kas", "ASSET"],
    [JOURNAL_TEST_ACCOUNTS.REVENUE, "Penjualan Barang", "REVENUE"],
    [JOURNAL_TEST_ACCOUNTS.COGS, "Beban Pokok Penjualan", "EXPENSE"],
    [JOURNAL_TEST_ACCOUNTS.INVENTORY, "Persediaan Barang", "ASSET"],
    [JOURNAL_TEST_ACCOUNTS.PAYABLE, "Utang Usaha", "LIABILITY"],
  ];
  const purposes: [string, string][] = [
    ["CASH_RECEIPT_DEFAULT", JOURNAL_TEST_ACCOUNTS.CASH],
    ["SALES_REVENUE", JOURNAL_TEST_ACCOUNTS.REVENUE],
    ["COGS", JOURNAL_TEST_ACCOUNTS.COGS],
    ["INVENTORY", JOURNAL_TEST_ACCOUNTS.INVENTORY],
    ["ACCOUNTS_PAYABLE", JOURNAL_TEST_ACCOUNTS.PAYABLE],
  ];
  return {
    accounts: defs.map(([id, name, type]) =>
      makeAccount({ id, companyId, name, type, code: id }),
    ),
    accountMappings: purposes.map(([purpose, accountId]) =>
      makeAccountMapping({ companyId, purpose, accountId }),
    ),
  };
}
