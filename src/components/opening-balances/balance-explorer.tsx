"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Eye, Landmark, Plus, Search } from "lucide-react";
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
import { OPENING_BALANCE_STATUS_LABELS } from "@/lib/constants";
import type { OpeningBalanceRow } from "@/lib/queries/opening-balances";
import { formatDate, formatIDR } from "@/lib/format";

const STATUS_STYLES: Record<string, string> = {
  DRAFT: "border-amber-500/25 bg-amber-500/10 text-amber-700",
  POSTED: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700",
  VOIDED: "border-rose-500/25 bg-rose-500/10 text-rose-700",
  CANCELLED: "border-border bg-muted text-muted-foreground",
};

export function BalanceStatusBadge({ status }: { status: string }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "border px-1.5 py-0 text-[9.5px] font-medium",
        STATUS_STYLES[status] ?? STATUS_STYLES.CANCELLED,
      )}
    >
      {OPENING_BALANCE_STATUS_LABELS[status] ?? status}
    </Badge>
  );
}

type StatusFilter = "all" | "DRAFT" | "POSTED" | "VOIDED" | "CANCELLED";

export function BalanceExplorer({
  balances,
  canManage,
}: {
  balances: OpeningBalanceRow[];
  canManage: boolean;
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    return balances.filter((row) => {
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (
        search &&
        !row.balanceNumber.toLowerCase().includes(search) &&
        !(row.memo ?? "").toLowerCase().includes(search)
      ) {
        return false;
      }
      return true;
    });
  }, [balances, query, statusFilter]);

  const posted = balances.find((row) => row.status === "POSTED");

  return (
    <>
      {posted ? (
        <div className="mb-4 rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-4 py-3">
          <p className="text-[12px] text-muted-foreground">
            Saldo awal aktif:{" "}
            <Link
              href={`/accounting/opening-balances/${posted.id}`}
              className="font-medium text-primary hover:underline"
            >
              {posted.balanceNumber}
            </Link>{" "}
            efektif {formatDate(posted.effectiveDate)}. Hanya satu saldo awal
            tercatat yang diizinkan per perusahaan — void untuk mengganti.
          </p>
        </div>
      ) : null}

      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari no. saldo awal atau memo…"
              aria-label="Cari saldo awal"
              className="h-9 pl-9"
            />
          </div>
          <Select
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as StatusFilter)}
          >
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
        </div>

        {canManage && !posted ? (
          <Button asChild size="sm" className="gap-1.5">
            <Link href="/accounting/opening-balances/new">
              <Plus className="size-3.5" />
              Saldo Awal Baru
            </Link>
          </Button>
        ) : null}
      </div>

      <SectionCard
        title="Riwayat Saldo Awal"
        description={`${filtered.length} catatan ditampilkan.`}
      >
        {balances.length === 0 ? (
          <EmptyState
            icon={<Landmark className="size-5" />}
            title="Belum ada saldo awal"
            description={
              canManage
                ? "Masukkan saldo akun terverifikasi pada tanggal cutover akuntansi."
                : "Belum ada saldo awal yang tercatat."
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
                  <TableHead>No. Saldo Awal</TableHead>
                  <TableHead>Tanggal Efektif</TableHead>
                  <TableHead className="text-right">Baris</TableHead>
                  <TableHead className="text-right">Total Debit</TableHead>
                  <TableHead className="text-right">Total Kredit</TableHead>
                  <TableHead>Dibuat</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-[60px]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-medium">
                      <Link
                        href={`/accounting/opening-balances/${row.id}`}
                        className="text-primary hover:underline"
                      >
                        {row.balanceNumber}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(row.effectiveDate)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.lineCount}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatIDR(row.totalDebit)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatIDR(row.totalCredit)}
                    </TableCell>
                    <TableCell className="text-[12px] text-muted-foreground">
                      {row.createdByName}
                    </TableCell>
                    <TableCell>
                      <BalanceStatusBadge status={row.status} />
                    </TableCell>
                    <TableCell>
                      <Button asChild variant="ghost" size="icon" className="size-7">
                        <Link
                          href={`/accounting/opening-balances/${row.id}`}
                          aria-label="Detail"
                        >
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
