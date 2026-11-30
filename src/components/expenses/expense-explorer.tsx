"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Eye, Plus, ReceiptText, Search } from "lucide-react";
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
import type { ExpenseRow } from "@/lib/queries/expenses";
import { formatDate, formatIDR } from "@/lib/format";
import { EXPENSE_STATUS_LABELS, PAYMENT_LABELS } from "@/lib/constants";

export const EXPENSE_STATUS_STYLES: Record<string, string> = {
  DRAFT: "border-amber-500/25 bg-amber-500/10 text-amber-700",
  POSTED: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700",
  VOIDED: "border-rose-500/25 bg-rose-500/10 text-rose-700",
  CANCELLED: "border-border bg-muted text-muted-foreground",
};

export function ExpenseStatusBadge({ status }: { status: string }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "border px-1.5 py-0 text-[9.5px] font-medium",
        EXPENSE_STATUS_STYLES[status] ?? EXPENSE_STATUS_STYLES.CANCELLED,
      )}
    >
      {EXPENSE_STATUS_LABELS[status] ?? status}
    </Badge>
  );
}

type StatusFilter = "all" | "DRAFT" | "POSTED" | "VOIDED" | "CANCELLED";

export function ExpenseExplorer({
  expenses,
  accounts,
  canManage,
}: {
  expenses: ExpenseRow[];
  accounts: { id: string; code: string; name: string }[];
  canManage: boolean;
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    const from = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
    const to = toDate ? new Date(`${toDate}T23:59:59.999`) : null;
    return expenses.filter((expense) => {
      if (statusFilter !== "all" && expense.status !== statusFilter) return false;
      if (accountFilter !== "all" && expense.accountId !== accountFilter) {
        return false;
      }
      if (methodFilter !== "all" && expense.paymentMethod !== methodFilter) {
        return false;
      }
      const date = new Date(expense.expenseDate);
      if (from && date < from) return false;
      if (to && date > to) return false;
      if (
        search &&
        !expense.expenseNumber.toLowerCase().includes(search) &&
        !expense.description.toLowerCase().includes(search) &&
        !(expense.reference ?? "").toLowerCase().includes(search)
      ) {
        return false;
      }
      return true;
    });
  }, [expenses, query, statusFilter, accountFilter, methodFilter, fromDate, toDate]);

  const totalAmount = filtered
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
              placeholder="Cari no. pengeluaran, deskripsi, referensi…"
              aria-label="Cari pengeluaran"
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

          <Select value={accountFilter} onValueChange={setAccountFilter}>
            <SelectTrigger className="h-9 w-[180px] text-[12px]">
              <SelectValue placeholder="Semua akun" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Akun Beban</SelectItem>
              {accounts.map((account) => (
                <SelectItem key={account.id} value={account.id}>
                  {account.code} — {account.name}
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
            <Link href="/expenses/new">
              <Plus className="size-3.5" />
              Pengeluaran Baru
            </Link>
          </Button>
        ) : null}
      </div>

      <SectionCard
        title="Riwayat Pengeluaran"
        description={`${filtered.length} pengeluaran ditampilkan. Total tercatat: ${formatIDR(totalAmount)}.`}
      >
        {expenses.length === 0 ? (
          <EmptyState
            icon={<ReceiptText className="size-5" />}
            title="Belum ada pengeluaran"
            description={
              canManage
                ? "Catat pengeluaran pertama perusahaan Anda."
                : "Belum ada pengeluaran yang tercatat."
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
                  <TableHead>No. Pengeluaran</TableHead>
                  <TableHead>Tanggal</TableHead>
                  <TableHead>Akun Beban</TableHead>
                  <TableHead>Deskripsi</TableHead>
                  <TableHead>Metode</TableHead>
                  <TableHead className="text-right">Jumlah</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-[60px]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((expense) => (
                  <TableRow key={expense.id}>
                    <TableCell className="font-medium">
                      <Link
                        href={`/expenses/${expense.id}`}
                        className="text-primary hover:underline"
                      >
                        {expense.expenseNumber}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(expense.expenseDate)}
                    </TableCell>
                    <TableCell>
                      <span className="text-[12px]">
                        {expense.accountCode} — {expense.accountName}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-[220px] truncate text-[12px]">
                      {expense.description}
                      {expense.reference ? (
                        <span className="ml-1 text-muted-foreground">
                          ({expense.reference})
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-[12px]">
                      {PAYMENT_LABELS[expense.paymentMethod] ?? expense.paymentMethod}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatIDR(expense.amount)}
                    </TableCell>
                    <TableCell>
                      <ExpenseStatusBadge status={expense.status} />
                    </TableCell>
                    <TableCell>
                      <Button asChild variant="ghost" size="icon" className="size-7">
                        <Link href={`/expenses/${expense.id}`} aria-label="Detail">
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
