"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Eye,
  Package,
  Plus,
  Search,
  ShoppingCart,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { cn } from "@/lib/utils";
import type {
  PurchaseRow,
  PurchaseSupplierOption,
} from "@/lib/queries/purchases";
import {
  formatDateTime,
  formatIDR,
  formatNumber,
} from "@/lib/format";

type StatusFilter =
  | "all"
  | "DRAFT"
  | "ORDERED"
  | "PARTIALLY_RECEIVED"
  | "RECEIVED"
  | "CANCELLED";

export const PURCHASE_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  ORDERED: "Dipesan",
  PARTIALLY_RECEIVED: "Diterima Sebagian",
  RECEIVED: "Diterima",
  CANCELLED: "Dibatalkan",
};

export const PURCHASE_STATUS_STYLES: Record<string, string> = {
  DRAFT: "border-amber-500/25 bg-amber-500/10 text-amber-700",
  ORDERED: "border-sky-500/25 bg-sky-500/10 text-sky-700",
  PARTIALLY_RECEIVED: "border-violet-500/25 bg-violet-500/10 text-violet-700",
  RECEIVED: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700",
  CANCELLED: "border-border bg-muted text-muted-foreground",
};

export function PurchaseStatusBadge({ status }: { status: string }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "border px-1.5 py-0 text-[9.5px] font-medium",
        PURCHASE_STATUS_STYLES[status] ?? PURCHASE_STATUS_STYLES.CANCELLED,
      )}
    >
      {PURCHASE_STATUS_LABELS[status] ?? status}
    </Badge>
  );
}

export function PurchaseExplorer({
  purchases,
  suppliers,
  canManage,
}: {
  purchases: PurchaseRow[];
  suppliers: PurchaseSupplierOption[];
  canManage: boolean;
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    const from = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
    const to = toDate ? new Date(`${toDate}T23:59:59.999`) : null;
    return purchases.filter((purchase) => {
      if (statusFilter !== "all" && purchase.status !== statusFilter) {
        return false;
      }
      if (supplierFilter !== "all" && purchase.supplier.id !== supplierFilter) {
        return false;
      }
      const created = new Date(purchase.createdAt);
      if (from && created < from) return false;
      if (to && created > to) return false;
      if (
        search &&
        !purchase.purchaseNumber.toLowerCase().includes(search) &&
        !purchase.supplier.name.toLowerCase().includes(search)
      ) {
        return false;
      }
      return true;
    });
  }, [purchases, query, statusFilter, supplierFilter, fromDate, toDate]);

  return (
    <>
      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari no. PO atau pemasok…"
              aria-label="Cari pembelian"
              className="h-9 pl-9"
            />
          </div>

          <Select
            value={statusFilter}
            onValueChange={(value) => setStatusFilter(value as StatusFilter)}
          >
            <SelectTrigger className="h-9 w-[150px] text-[12px]">
              <SelectValue placeholder="Semua status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Status</SelectItem>
              <SelectItem value="DRAFT">Draft</SelectItem>
              <SelectItem value="ORDERED">Dipesan</SelectItem>
              <SelectItem value="PARTIALLY_RECEIVED">
                Diterima Sebagian
              </SelectItem>
              <SelectItem value="RECEIVED">Diterima</SelectItem>
              <SelectItem value="CANCELLED">Dibatalkan</SelectItem>
            </SelectContent>
          </Select>

          <Select value={supplierFilter} onValueChange={setSupplierFilter}>
            <SelectTrigger className="h-9 w-[170px] text-[12px]">
              <SelectValue placeholder="Semua pemasok" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Pemasok</SelectItem>
              {suppliers.map((supplier) => (
                <SelectItem key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Input
            type="date"
            value={fromDate}
            onChange={(event) => setFromDate(event.target.value)}
            className="h-9 w-[140px] text-[12px]"
            aria-label="Dari tanggal"
          />
          <Input
            type="date"
            value={toDate}
            onChange={(event) => setToDate(event.target.value)}
            className="h-9 w-[140px] text-[12px]"
            aria-label="Sampai tanggal"
          />
        </div>

        {canManage ? (
          <Button asChild size="sm" className="gap-1.5">
            <Link href="/purchases/new">
              <Plus className="size-3.5" />
              Pembelian Baru
            </Link>
          </Button>
        ) : null}
      </div>

      <SectionCard
        title="Riwayat Pembelian"
        description={`${filtered.length} pembelian ditampilkan dari ${purchases.length} pembelian terdaftar.`}
      >
        {purchases.length === 0 ? (
          <EmptyState
            icon={<ShoppingCart className="size-5" />}
            title="Belum ada pembelian"
            description={
              canManage
                ? "Buat pesanan pembelian pertama dari pemasok Anda."
                : "Belum ada pembelian yang tercatat."
            }
            action={
              canManage ? (
                <Button asChild size="sm" className="gap-1.5">
                  <Link href="/purchases/new">
                    <Plus className="size-3.5" />
                    Pembelian Baru
                  </Link>
                </Button>
              ) : undefined
            }
            className="border-0 bg-transparent py-10"
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Search className="size-5" />}
            title="Tidak ada pembelian yang cocok"
            description="Coba ubah kata kunci atau filter."
            className="border-0 bg-transparent py-10"
          />
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[900px]">
              <div className="flex items-center gap-3 border-b border-border/70 px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                <span className="min-w-0 flex-1">Pembelian</span>
                <span className="hidden w-[160px] lg:block">Pemasok</span>
                <span className="hidden w-[110px] xl:block">Gudang</span>
                <span className="hidden w-[90px] md:block">Item</span>
                <span className="hidden w-[120px] md:block">Total</span>
                <span className="hidden w-[130px] lg:block">Tanggal</span>
                <span className="w-[110px]">Status</span>
                <span className="w-[44px]" />
              </div>
              <ul className="divide-y divide-border/50">
                {filtered.map((purchase) => (
                  <li
                    key={purchase.id}
                    className="flex items-center gap-3 px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/purchases/${purchase.id}`}
                        className="font-mono text-[11.5px] font-medium text-primary hover:underline"
                      >
                        {purchase.purchaseNumber}
                      </Link>
                      <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground lg:hidden">
                        {purchase.supplier.name}
                      </p>
                    </div>

                    <span className="hidden w-[160px] truncate text-[11px] text-muted-foreground lg:block">
                      {purchase.supplier.name}
                    </span>

                    <span className="hidden w-[110px] truncate text-[11px] text-muted-foreground xl:block">
                      {purchase.warehouse.code}
                    </span>

                    <span className="hidden w-[90px] items-center gap-1 text-[11px] text-muted-foreground md:flex">
                      <Package className="size-3" />
                      {formatNumber(purchase.itemCount)}
                    </span>

                    <span className="hidden w-[120px] text-[11px] font-medium tabular-nums text-foreground md:block">
                      {formatIDR(purchase.totalAmount)}
                    </span>

                    <span className="hidden w-[130px] text-[11px] text-muted-foreground lg:block">
                      {formatDateTime(purchase.createdAt)}
                    </span>

                    <span className="w-[110px]">
                      <PurchaseStatusBadge status={purchase.status} />
                    </span>

                    <span className="flex w-[44px] items-center justify-end">
                      <Button
                        asChild
                        variant="ghost"
                        size="icon"
                        className="size-7 text-muted-foreground"
                      >
                        <Link
                          href={`/purchases/${purchase.id}`}
                          aria-label={`Lihat ${purchase.purchaseNumber}`}
                        >
                          <Eye className="size-3.5" />
                        </Link>
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </SectionCard>
    </>
  );
}
