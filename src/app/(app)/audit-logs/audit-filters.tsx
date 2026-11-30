"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SearchInput } from "@/components/shared/search-input";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AUDIT_ACTION_LABELS } from "@/lib/constants";
import { PERIOD_PRESETS } from "@/lib/periods";
import type { AuditLogActorOption } from "@/lib/queries/audit-logs";

interface AuditFiltersProps {
  q: string;
  period: string;
  from: string;
  to: string;
  actor: string;
  action: string;
  entityType: string;
  actors: AuditLogActorOption[];
}

const ENTITY_OPTIONS = [
  { value: "Sale", label: "Penjualan" },
  { value: "Purchase", label: "Pembelian" },
  { value: "PurchaseReceipt", label: "Penerimaan Pembelian" },
  { value: "StockTransfer", label: "Transfer Stok" },
  { value: "Product", label: "Produk" },
  { value: "Category", label: "Kategori" },
  { value: "BusinessPartner", label: "Mitra Usaha" },
  { value: "Account", label: "Akun" },
  { value: "AccountMapping", label: "Pemetaan Akun Jurnal" },
  { value: "Warehouse", label: "Gudang" },
  { value: "User", label: "Pengguna" },
  { value: "Company", label: "Perusahaan" },
  { value: "CostingConfig", label: "Konfigurasi Costing" },
] as const;

export function AuditFilters({
  q,
  period,
  from,
  to,
  actor,
  action,
  entityType,
  actors,
}: AuditFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function replace(mutate: (params: URLSearchParams) => void) {
    const params = new URLSearchParams(searchParams.toString());
    mutate(params);
    params.delete("page");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  function update(key: string, value: string) {
    replace((params) => {
      if (value && value !== "all") params.set(key, value);
      else params.delete(key);
    });
  }

  function updatePeriod(value: string) {
    replace((params) => {
      params.set("period", value);
      if (value !== "custom") {
        params.delete("from");
        params.delete("to");
      }
    });
  }

  function updateDate(key: "from" | "to", value: string) {
    replace((params) => {
      params.set("period", "custom");
      if (value) params.set(key, value);
      else params.delete(key);
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <SearchInput
          defaultValue={q}
          placeholder="Cari keterangan atau pengguna…"
          className="sm:w-[260px]"
        />

        <div className="flex flex-wrap items-center gap-2">
          <Select value={period} onValueChange={updatePeriod}>
            <SelectTrigger className="h-9 w-[140px] text-[12px]">
              <SelectValue placeholder="Periode" />
            </SelectTrigger>
            <SelectContent>
              {PERIOD_PRESETS.map((preset) => (
                <SelectItem key={preset.value} value={preset.value}>
                  {preset.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={actor || "all"}
            onValueChange={(value) => update("actor", value)}
          >
            <SelectTrigger className="h-9 w-[150px] text-[12px]">
              <SelectValue placeholder="Pengguna" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua pengguna</SelectItem>
              {actors.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.fullName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={action || "all"}
            onValueChange={(value) => update("action", value)}
          >
            <SelectTrigger className="h-9 w-[130px] text-[12px]">
              <SelectValue placeholder="Aksi" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua aksi</SelectItem>
              {Object.entries(AUDIT_ACTION_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={entityType || "all"}
            onValueChange={(value) => update("entity", value)}
          >
            <SelectTrigger className="h-9 w-[160px] text-[12px]">
              <SelectValue placeholder="Entitas" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua entitas</SelectItem>
              {ENTITY_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {period === "custom" ? (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            value={from}
            onChange={(event) => updateDate("from", event.target.value)}
            className="h-8 w-[150px] text-[12px]"
            aria-label="Tanggal mulai"
          />
          <span className="text-[11px] text-muted-foreground">hingga</span>
          <Input
            type="date"
            value={to}
            onChange={(event) => updateDate("to", event.target.value)}
            className="h-8 w-[150px] text-[12px]"
            aria-label="Tanggal akhir"
          />
        </div>
      ) : null}
    </div>
  );
}
