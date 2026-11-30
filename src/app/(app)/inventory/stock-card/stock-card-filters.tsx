"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SearchInput } from "@/components/shared/search-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import {
  MOVEMENT_LABELS,
  STOCK_MOVEMENT_FILTERS,
  type StockMovementFilter,
} from "@/lib/constants";
import { PERIOD_PRESETS } from "@/lib/periods";
import type { ProductOption } from "@/lib/queries/stock-card";
import type { WarehouseOption } from "@/lib/queries/stock-opname";

interface StockCardFiltersProps {
  q: string;
  period: string;
  from: string;
  to: string;
  product: string;
  warehouse: string;
  type: StockMovementFilter;
  products: ProductOption[];
  warehouses: WarehouseOption[];
}

export function StockCardFilters({
  q,
  period,
  from,
  to,
  product,
  warehouse,
  type,
  products,
  warehouses,
}: StockCardFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function replace(mutate: (params: URLSearchParams) => void) {
    const params = new URLSearchParams(searchParams.toString());
    mutate(params);
    params.delete("page");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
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
          placeholder="Cari referensi atau keterangan…"
          className="sm:w-[240px]"
        />

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={product || "all"}
            onValueChange={(value) => update("product", value)}
          >
            <SelectTrigger className="h-9 w-[220px] text-[12px]">
              <SelectValue placeholder="Pilih produk" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Pilih produk…</SelectItem>
              {products.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.name} ({option.sku})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={warehouse || "all"}
            onValueChange={(value) => update("warehouse", value)}
          >
            <SelectTrigger className="h-9 w-[150px] text-[12px]">
              <SelectValue placeholder="Gudang" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua gudang</SelectItem>
              {warehouses.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={type}
            onValueChange={(value) => update("type", value)}
          >
            <SelectTrigger className="h-9 w-[150px] text-[12px]">
              <SelectValue placeholder="Jenis mutasi" />
            </SelectTrigger>
            <SelectContent>
              {STOCK_MOVEMENT_FILTERS.map((value) => (
                <SelectItem key={value} value={value}>
                  {value === "all" ? "Semua jenis" : MOVEMENT_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={period} onValueChange={updatePeriod}>
            <SelectTrigger className="h-9 w-[130px] text-[12px]">
              <SelectValue placeholder="Periode" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua waktu</SelectItem>
              {PERIOD_PRESETS.map((preset) => (
                <SelectItem key={preset.value} value={preset.value}>
                  {preset.label}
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
