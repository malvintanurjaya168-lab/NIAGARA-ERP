"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Banknote, Eye, Plus, Search } from "lucide-react";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { cn } from "@/lib/utils";
import type { SupplierPaymentRow } from "@/lib/queries/supplier-payments";
import { formatDate, formatIDR } from "@/lib/format";
import {
  PAYMENT_LABELS,
  SUPPLIER_PAYMENT_STATUS_LABELS,
} from "@/lib/constants";

export const PAYMENT_STATUS_STYLES: Record<string, string> = {
  DRAFT: "border-amber-500/25 bg-amber-500/10 text-amber-700",
  POSTED: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700",
  VOIDED: "border-rose-500/25 bg-rose-500/10 text-rose-700",
  CANCELLED: "border-border bg-muted text-muted-foreground",
};

export function PaymentStatusBadge({ status }: { status: string }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "border px-1.5 py-0 text-[9.5px] font-medium",
        PAYMENT_STATUS_STYLES[status] ?? PAYMENT_STATUS_STYLES.CANCELLED,
      )}
    >
      {SUPPLIER_PAYMENT_STATUS_LABELS[status] ?? status}
    </Badge>
  );
}

type StatusFilter = "all" | "DRAFT" | "POSTED" | "VOIDED" | "CANCELLED";

export function PaymentExplorer({
  payments,
  suppliers,
  canManage,
}: {
  payments: SupplierPaymentRow[];
  suppliers: { id: string; name: string; code: string | null }[];
  canManage: boolean;
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    const from = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
    const to = toDate ? new Date(`${toDate}T23:59:59.999`) : null;
    return payments.filter((payment) => {
      if (statusFilter !== "all" && payment.status !== statusFilter) return false;
      if (supplierFilter !== "all" && payment.supplierId !== supplierFilter) {
        return false;
      }
      if (methodFilter !== "all" && payment.paymentMethod !== methodFilter) {
        return false;
      }
      const date = new Date(payment.paymentDate);
      if (from && date < from) return false;
      if (to && date > to) return false;
      if (
        search &&
        !payment.paymentNumber.toLowerCase().includes(search) &&
        !payment.supplierName.toLowerCase().includes(search) &&
        !(payment.reference ?? "").toLowerCase().includes(search)
      ) {
        return false;
      }
      return true;
    });
  }, [payments, query, statusFilter, supplierFilter, methodFilter, fromDate, toDate]);

  const postedTotal = filtered
    .filter((row) => row.status === "POSTED")
    .reduce((sum, row) => sum + row.amount, 0);

  return (
    <>
      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari no. pembayaran, pemasok, referensi…"
              aria-label="Cari pembayaran"
              className="h-9 pl-9"
            />
          </div>

          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
            <SelectTrigger className="h-9 w-[140px] text-[12px]">
              <SelectValue placeholder="Semua status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Status</SelectItem>
              <SelectItem value="DRAFT">Draft</SelectItem>
              <SelectItem value="POSTED">Tercatat</SelectItem>
              <SelectItem value="VOIDED">Void</SelectItem>
              <SelectItem value="CANCELLED">Dibatalkan</SelectItem>
            </SelectContent>
          </Select>

          <Select value={supplierFilter} onValueChange={setSupplierFilter}>
            <SelectTrigger className="h-9 w-[180px] text-[12px]">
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

          <Select value={methodFilter} onValueChange={setMethodFilter}>
            <SelectTrigger className="h-9 w-[140px] text-[12px]">
              <SelectValue placeholder="Semua metode" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Metode</SelectItem>
              {Object.entries(PAYMENT_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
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
            <Link href="/supplier-payments/new">
              <Plus className="size-3.5" />
              Pembayaran Baru
            </Link>
          </Button>
        ) : null}
      </div>

      <SectionCard
        title="Riwayat Pembayaran Supplier"
        description={`${filtered.length} pembayaran ditampilkan. Total tercatat: ${formatIDR(postedTotal)}.`}
      >
        {payments.length === 0 ? (
          <EmptyState
            icon={<Banknote className="size-5" />}
            title="Belum ada pembayaran"
            description={
              canManage
                ? "Buat pembayaran pertama untuk melunasi tagihan pemasok."
                : "Belum ada pembayaran supplier yang tercatat."
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Search className="size-5" />}
            title="Tidak ada hasil"
            description="Coba ubah kata kunci atau filter Anda."
          />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>No. Pembayaran</TableHead>
                  <TableHead>Tanggal</TableHead>
                  <TableHead>Pemasok</TableHead>
                  <TableHead>Alokasi</TableHead>
                  <TableHead>Metode</TableHead>
                  <TableHead className="text-right">Jumlah</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-[60px]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((payment) => (
                  <TableRow key={payment.id}>
                    <TableCell className="font-medium">
                      <Link
                        href={`/supplier-payments/${payment.id}`}
                        className="text-primary hover:underline"
                      >
                        {payment.paymentNumber}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(payment.paymentDate)}
                    </TableCell>
                    <TableCell className="text-[12px]">
                      {payment.supplierName}
                      {payment.supplierCode ? (
                        <span className="ml-1 text-muted-foreground">
                          ({payment.supplierCode})
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-[12px] text-muted-foreground">
                      {payment.allocationCount} penerimaan
                    </TableCell>
                    <TableCell className="text-[12px]">
                      {PAYMENT_LABELS[payment.paymentMethod] ?? payment.paymentMethod}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatIDR(payment.amount)}
                    </TableCell>
                    <TableCell>
                      <PaymentStatusBadge status={payment.status} />
                    </TableCell>
                    <TableCell>
                      <Button asChild variant="ghost" size="icon" className="size-7">
                        <Link href={`/supplier-payments/${payment.id}`} aria-label="Detail">
                          <Eye className="size-3.5" />
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </SectionCard>
    </>
  );
}
