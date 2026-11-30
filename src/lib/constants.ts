export const PAYMENT_METHODS = [
  { value: "CASH", label: "Tunai", short: "Tunai" },
  { value: "BANK_TRANSFER", label: "Transfer Bank", short: "Transfer" },
  { value: "QRIS", label: "QRIS", short: "QRIS" },
  { value: "CARD", label: "Kartu Debit/Kredit", short: "Kartu" },
  { value: "E_WALLET", label: "E-Wallet", short: "E-Wallet" },
] as const;

export type PaymentMethodValue = (typeof PAYMENT_METHODS)[number]["value"];

export const PAYMENT_LABELS: Record<string, string> = Object.fromEntries(
  PAYMENT_METHODS.map((method) => [method.value, method.label]),
);

export const PAYMENT_SHORT_LABELS: Record<string, string> = Object.fromEntries(
  PAYMENT_METHODS.map((method) => [method.value, method.short]),
);

export const SALE_STATUS_LABELS: Record<string, string> = {
  COMPLETED: "Selesai",
  VOIDED: "Dibatalkan",
};

export const JOURNAL_SOURCE_LABELS: Record<string, string> = {
  SALE: "Penjualan",
  SALE_VOID: "Pembatalan Penjualan",
  PURCHASE_RECEIPT: "Penerimaan Pembelian",
  EXPENSE: "Pengeluaran",
  EXPENSE_VOID: "Pembatalan Pengeluaran",
  SUPPLIER_PAYMENT: "Pembayaran Supplier",
  SUPPLIER_PAYMENT_VOID: "Pembatalan Pembayaran Supplier",
  OPENING_BALANCE: "Saldo Awal",
  OPENING_BALANCE_VOID: "Pembatalan Saldo Awal",
  FIXED_ASSET: "Aset Tetap",
  FIXED_ASSET_DEPRECIATION: "Penyusutan Aset Tetap",
  FIXED_ASSET_DISPOSAL: "Pelepasan Aset Tetap",
};

export const OPENING_BALANCE_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  POSTED: "Tercatat",
  VOIDED: "Void",
  CANCELLED: "Dibatalkan",
};

export const EXPENSE_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  POSTED: "Tercatat",
  VOIDED: "Void",
  CANCELLED: "Dibatalkan",
};

export const SUPPLIER_PAYMENT_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  POSTED: "Tercatat",
  VOIDED: "Void",
  CANCELLED: "Dibatalkan",
};

export const JOURNAL_STATUS_LABELS: Record<string, string> = {
  POSTED: "Tercatat",
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  CREATE: "Dibuat",
  UPDATE: "Diubah",
  DELETE: "Dihapus",
  ACTIVATE: "Diaktifkan",
  DEACTIVATE: "Dinonaktifkan",
  VOID: "Void",
  SUBMIT: "Dikirim",
  CANCEL: "Dibatalkan",
  RECEIVE: "Diterima",
  COMPLETE: "Diselesaikan",
  POST: "Diposting",
  APPROVE: "Disetujui",
};

export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  Sale: "Penjualan",
  Purchase: "Pembelian",
  PurchaseReceipt: "Penerimaan Pembelian",
  StockTransfer: "Transfer Stok",
  StockOpnameSession: "Stock Opname",
  Product: "Produk",
  ProductUnit: "Satuan Produk",
  Category: "Kategori",
  BusinessPartner: "Mitra Usaha",
  Account: "Akun",
  AccountMapping: "Pemetaan Akun Jurnal",
  JournalEntry: "Jurnal",
  Warehouse: "Gudang",
  Expense: "Pengeluaran",
  SupplierPayment: "Pembayaran Supplier",
  SupplierPaymentAllocation: "Alokasi Pembayaran Supplier",
  User: "Pengguna",
  Company: "Perusahaan",
  CostingConfig: "Konfigurasi Costing",
};

export const MOVEMENT_LABELS: Record<string, string> = {
  STOCK_IN: "Stok Masuk",
  STOCK_OUT: "Stok Keluar",
  ADJUSTMENT: "Penyesuaian",
  SALE: "Penjualan",
  SALE_VOID: "Pembatalan Penjualan",
  TRANSFER_OUT: "Transfer Keluar",
  TRANSFER_IN: "Transfer Masuk",
  PURCHASE_IN: "Penerimaan Pembelian",
};

export const STOCK_MOVEMENT_FILTERS = [
  "all",
  "STOCK_IN",
  "STOCK_OUT",
  "ADJUSTMENT",
  "SALE",
  "SALE_VOID",
  "TRANSFER_OUT",
  "TRANSFER_IN",
  "PURCHASE_IN",
] as const;

export type StockMovementFilter = (typeof STOCK_MOVEMENT_FILTERS)[number];

export const MOVEMENT_TONES: Record<string, string> = {
  STOCK_IN: "bg-emerald-500/10 text-emerald-700 border-emerald-500/20",
  STOCK_OUT: "bg-amber-500/10 text-amber-700 border-amber-500/20",
  ADJUSTMENT: "bg-sky-500/10 text-sky-700 border-sky-500/20",
  SALE: "bg-primary/10 text-primary border-primary/20",
  SALE_VOID: "bg-rose-500/10 text-rose-700 border-rose-500/20",
  TRANSFER_OUT: "bg-violet-500/10 text-violet-700 border-violet-500/20",
  TRANSFER_IN: "bg-teal-500/10 text-teal-700 border-teal-500/20",
  PURCHASE_IN: "bg-emerald-500/10 text-emerald-700 border-emerald-500/20",
};

export const STOCK_STATUS = {
  inStock: { label: "Tersedia", className: "bg-emerald-500/10 text-emerald-700 border-emerald-500/20" },
  low: { label: "Stok Menipis", className: "bg-amber-500/10 text-amber-700 border-amber-500/20" },
  out: { label: "Stok Habis", className: "bg-rose-500/10 text-rose-700 border-rose-500/20" },
} as const;

export const UNITS = [
  "pcs",
  "unit",
  "box",
  "pack",
  "lusin",
  "kg",
  "gram",
  "liter",
  "ml",
  "meter",
  "botol",
  "kaleng",
] as const;

export const PAGE_SIZE = 10;
export const SALES_PAGE_SIZE = 12;

export const ACCOUNT_TYPES = [
  "ASSET",
  "LIABILITY",
  "EQUITY",
  "REVENUE",
  "EXPENSE",
] as const;

export type AccountTypeValue = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_TYPE_LABELS: Record<AccountTypeValue, string> = {
  ASSET: "Aset",
  LIABILITY: "Utang",
  EQUITY: "Modal",
  REVENUE: "Pendapatan",
  EXPENSE: "Beban",
};

export const ACCOUNT_TYPE_BADGE: Record<AccountTypeValue, string> = {
  ASSET: "border-sky-500/20 bg-sky-500/10 text-sky-700",
  LIABILITY: "border-amber-500/20 bg-amber-500/10 text-amber-700",
  EQUITY: "border-violet-500/20 bg-violet-500/10 text-violet-700",
  REVENUE: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700",
  EXPENSE: "border-rose-500/20 bg-rose-500/10 text-rose-700",
};
