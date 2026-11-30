import {
  ArrowLeftRight,
  Banknote,
  BarChart3,
  BookOpenText,
  ClipboardList,
  CreditCard,
  Handshake,
  History,
  Landmark,
  LayoutDashboard,
  Package,
  ReceiptText,
  ScanLine,
  Settings,
  ShoppingCart,
  Users,
  Wallet,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import type { Permission } from "@/lib/roles";

export interface NavItem {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
  permission: Permission;
  matchPrefixes: string[];
}

export interface NavSection {
  label: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    label: "Ikhtisar",
    items: [
      {
        href: "/dashboard",
        label: "Dasbor",
        description: "Ringkasan performa bisnis",
        icon: LayoutDashboard,
        permission: "dashboard.view",
        matchPrefixes: ["/dashboard"],
      },
    ],
  },
  {
    label: "Operasional",
    items: [
      {
        href: "/inventory",
        label: "Inventaris",
        description: "Produk dan ketersediaan stok",
        icon: Package,
        permission: "inventory.view",
        matchPrefixes: ["/inventory"],
      },
      {
        href: "/pos",
        label: "Point of Sale",
        description: "Proses transaksi penjualan",
        icon: ScanLine,
        permission: "pos.use",
        matchPrefixes: ["/pos"],
      },
      {
        href: "/sales",
        label: "Penjualan",
        description: "Riwayat dan detail transaksi",
        icon: ReceiptText,
        permission: "sales.view",
        matchPrefixes: ["/sales"],
      },
      {
        href: "/warehouses",
        label: "Gudang",
        description: "Lokasi penyimpanan dan stok per gudang",
        icon: Warehouse,
        permission: "warehouses.view",
        matchPrefixes: ["/warehouses"],
      },
      {
        href: "/inventory/stock-card",
        label: "Kartu Stok",
        description: "Saldo dan riwayat stok per produk",
        icon: CreditCard,
        permission: "inventory.movements",
        matchPrefixes: ["/inventory/stock-card"],
      },
      {
        href: "/inventory/stock-opname",
        label: "Stock Opname",
        description: "Penghitungan fisik stok per gudang",
        icon: ClipboardList,
        permission: "inventory.view",
        matchPrefixes: ["/inventory/stock-opname"],
      },
      {
        href: "/inventory/transfers",
        label: "Transfer Stok",
        description: "Pemindahan stok antar gudang",
        icon: ArrowLeftRight,
        permission: "transfers.view",
        matchPrefixes: ["/inventory/transfers"],
      },
      {
        href: "/purchases",
        label: "Pembelian",
        description: "Pesanan dan penerimaan dari pemasok",
        icon: ShoppingCart,
        permission: "purchases.view",
        matchPrefixes: ["/purchases"],
      },
      {
        href: "/partners",
        label: "Mitra Usaha",
        description: "Pelanggan dan pemasok",
        icon: Handshake,
        permission: "partners.view",
        matchPrefixes: ["/partners"],
      },
    ],
  },
  {
    label: "Analitik & Admin",
    items: [
      {
        href: "/journals",
        label: "Jurnal",
        description: "Jurnal otomatis dari transaksi",
        icon: BookOpenText,
        permission: "journals.view",
        matchPrefixes: ["/journals"],
      },
      {
        href: "/expenses",
        label: "Pengeluaran",
        description: "Biaya operasional dan jurnal otomatis",
        icon: Wallet,
        permission: "expenses.view",
        matchPrefixes: ["/expenses"],
      },
      {
        href: "/supplier-payments",
        label: "Pembayaran Supplier",
        description: "Pelunasan tagihan penerimaan pembelian",
        icon: Banknote,
        permission: "supplierPayments.view",
        matchPrefixes: ["/supplier-payments"],
      },
      {
        href: "/fixed-assets",
        label: "Aset Tetap",
        description: "Register aset dan penyusutan straight-line",
        icon: Landmark,
        permission: "fixedassets.view",
        matchPrefixes: ["/fixed-assets"],
      },
      {
        href: "/accounts",
        label: "Bagan Akun",
        description: "Struktur dan klasifikasi akun",
        icon: BookOpenText,
        permission: "accounts.view",
        matchPrefixes: ["/accounts"],
      },
      {
        href: "/accounting/opening-balances",
        label: "Saldo Awal",
        description: "Saldo awal akun saat cutover",
        icon: BookOpenText,
        permission: "openingBalances.view",
        matchPrefixes: ["/accounting"],
      },
      {
        href: "/audit-logs",
        label: "Log Aktivitas",
        description: "Jejak audit seluruh aktivitas",
        icon: History,
        permission: "audit.view",
        matchPrefixes: ["/audit-logs"],
      },
      {
        href: "/reports/financial",
        label: "Laporan Keuangan",
        description: "Pendapatan, HPP, dan laba kotor",
        icon: BarChart3,
        permission: "reports.view",
        matchPrefixes: ["/reports/financial"],
      },
      {
        href: "/reports/trial-balance",
        label: "Neraca Saldo",
        description: "Total debit dan kredit per akun",
        icon: BarChart3,
        permission: "reports.accounting.view",
        matchPrefixes: ["/reports/trial-balance"],
      },
      {
        href: "/reports/general-ledger",
        label: "Buku Besar",
        description: "Mutasi akun dan saldo berjalan",
        icon: BarChart3,
        permission: "reports.accounting.view",
        matchPrefixes: ["/reports/general-ledger"],
      },
      {
        href: "/reports/financial-statements",
        label: "Laporan Keuangan",
        description: "Posisi keuangan, laba rugi, dan CALK (SAK EMKM)",
        icon: BarChart3,
        permission: "reports.accounting.view",
        matchPrefixes: ["/reports/financial-statements", "/reports/balance-sheet", "/reports/income-statement", "/reports/financial-notes"],
      },
      {
        href: "/tax",
        label: "Pajak",
        description: "PPN, PPh Final, PPh 21 & 23",
        icon: Landmark,
        permission: "tax.view",
        matchPrefixes: ["/tax"],
      },
      {
        href: "/settings/financial-report-mapping",
        label: "Pemetaan Laporan",
        description: "Petakan akun ke pos laporan keuangan",
        icon: Settings,
        permission: "financialMapping.manage",
        matchPrefixes: ["/settings/financial-report-mapping"],
      },
      {
        href: "/users",
        label: "Pengguna",
        description: "Akun dan peran tim",
        icon: Users,
        permission: "users.manage",
        matchPrefixes: ["/users"],
      },
      {
        href: "/settings",
        label: "Pengaturan",
        description: "Profil dan preferensi perusahaan",
        icon: Settings,
        permission: "settings.manage",
        matchPrefixes: ["/settings"],
      },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_SECTIONS.flatMap((section) => section.items);

export const PATH_LABELS: Record<string, string> = {
  "/dashboard": "Dasbor",
  "/inventory": "Inventaris",
  "/inventory/movements": "Riwayat Pergerakan Stok",
  "/inventory/stock-card": "Kartu Stok",
  "/inventory/stock-opname": "Stock Opname",
  "/inventory/transfers": "Transfer Stok",
  "/purchases": "Pembelian",
  "/partners": "Mitra Usaha",
  "/pos": "Point of Sale",
  "/sales": "Transaksi Penjualan",
  "/warehouses": "Manajemen Gudang",
  "/accounts": "Bagan Akun",
  "/accounting/opening-balances": "Saldo Awal",
  "/journals": "Jurnal Umum",
  "/expenses": "Pengeluaran",
  "/fixed-assets": "Aset Tetap",
  "/supplier-payments": "Pembayaran Supplier",
  "/audit-logs": "Log Aktivitas",
  "/reports": "Laporan",
  "/reports/financial": "Laporan Keuangan",
  "/reports/trial-balance": "Neraca Saldo",
  "/reports/general-ledger": "Buku Besar",
  "/reports/financial-statements": "Laporan Keuangan",
  "/reports/balance-sheet": "Laporan Posisi Keuangan",
  "/reports/income-statement": "Laporan Laba Rugi",
  "/reports/financial-notes": "Catatan atas Laporan Keuangan",
  "/settings/financial-report-mapping": "Pemetaan Laporan Keuangan",
  "/tax": "Pajak",
  "/tax/pph-final": "PPh Final UMKM",
  "/tax/payroll": "PPh 21 Payroll",
  "/tax/ppn": "PPN",
  "/tax/withholding": "PPh 23",
  "/tax/settlements": "Pelunasan Pajak",
  "/settings/tax": "Pengaturan Pajak",
  "/users": "Pengguna",
  "/settings": "Pengaturan",
  "/profile": "Profil Saya",
  "/unauthorized": "Akses Ditolak",
};

export function isNavItemActive(pathname: string, item: NavItem): boolean {
  return item.matchPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
