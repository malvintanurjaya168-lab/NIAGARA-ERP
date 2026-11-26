import {
  ArrowLeftRight,
  BarChart3,
  BookOpenText,
  Handshake,
  LayoutDashboard,
  Package,
  ReceiptText,
  ScanLine,
  Settings,
  ShoppingCart,
  Users,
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
        href: "/accounts",
        label: "Bagan Akun",
        description: "Struktur dan klasifikasi akun",
        icon: BookOpenText,
        permission: "accounts.view",
        matchPrefixes: ["/accounts"],
      },
      {
        href: "/reports/financial",
        label: "Laporan Keuangan",
        description: "Pendapatan, HPP, dan laba kotor",
        icon: BarChart3,
        permission: "reports.view",
        matchPrefixes: ["/reports"],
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
  "/inventory/transfers": "Transfer Stok",
  "/purchases": "Pembelian",
  "/partners": "Mitra Usaha",
  "/pos": "Point of Sale",
  "/sales": "Transaksi Penjualan",
  "/warehouses": "Manajemen Gudang",
  "/accounts": "Bagan Akun",
  "/reports": "Laporan",
  "/reports/financial": "Laporan Keuangan",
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
