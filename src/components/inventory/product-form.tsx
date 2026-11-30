"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Info, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SubmitButton } from "@/components/shared/submit-button";
import { FieldError } from "@/components/shared/field-error";
import {
  createProductAction,
  updateProductAction,
} from "@/lib/actions/inventory";
import { UNITS } from "@/lib/constants";
import { formatIDR, formatQuantity } from "@/lib/format";
import type { CategoryOption, ProductUnitInfo } from "@/lib/queries/inventory";
import type { ActionResult } from "@/lib/errors";

export interface ProductFormUnit {
  id?: string;
  unit: string;
  conversionFactor: string;
  sellingPriceOverride: string;
  isActive: boolean;
}

export interface ProductFormValues {
  id: string;
  name: string;
  sku: string;
  categoryId: string | null;
  unit: string;
  purchasePrice: number;
  sellingPrice: number;
  stockQuantity: number;
  minimumStock: number;
  isActive: boolean;
  taxCategory?: string;
  priceIncludesVat?: boolean;
  units?: ProductUnitInfo[];
}

interface ProductFormProps {
  categories: CategoryOption[];
  product?: ProductFormValues;
  costingMethod?: string;
}

export function ProductForm({
  categories,
  product,
  costingMethod = "LAST_COST",
}: ProductFormProps) {
  const isEdit = Boolean(product);
  const router = useRouter();
  const [state, formAction] = useActionState<ActionResult | undefined, FormData>(
    isEdit ? updateProductAction : createProductAction,
    undefined,
  );

  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      toast.success(state.message ?? "Produk disimpan.");
      if (state.id) {
        router.push(`/inventory/${state.id}`);
        router.refresh();
      }
    } else {
      toast.error(state.error);
    }
  }, [state, router]);

  const errors = state && !state.ok ? state.fieldErrors : undefined;

  const [unitRows, setUnitRows] = useState<ProductFormUnit[]>(() =>
    (product?.units ?? []).map((unit) => ({
      id: unit.id,
      unit: unit.unit,
      conversionFactor: String(unit.conversionFactor),
      sellingPriceOverride:
        unit.sellingPriceOverride === null
          ? ""
          : String(unit.sellingPriceOverride),
      isActive: unit.isActive,
    })),
  );
  const [baseUnit, setBaseUnit] = useState(product?.unit ?? "pcs");
  const [sellingPrice, setSellingPrice] = useState(
    product?.sellingPrice !== undefined ? String(product.sellingPrice) : "",
  );

  const unitsJson = useMemo(
    () =>
      JSON.stringify(
        unitRows.map((row, index) => ({
          ...(row.id ? { id: row.id } : {}),
          unit: row.unit,
          conversionFactor: row.conversionFactor === "" ? 0 : Number(row.conversionFactor),
          ...(row.sellingPriceOverride.trim() !== ""
            ? { sellingPriceOverride: Number(row.sellingPriceOverride) }
            : {}),
          isActive: row.isActive,
          sortOrder: index,
        })),
      ),
    [unitRows],
  );

  function updateUnitRow(index: number, patch: Partial<ProductFormUnit>) {
    setUnitRows((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  }

  function removeUnitRow(index: number) {
    setUnitRows((rows) => rows.filter((_, i) => i !== index));
  }

  const baseFactorPreview = (factorText: string) => {
    const factor = Number(factorText);
    const price = Number(sellingPrice);
    if (!Number.isFinite(factor) || factor <= 0) return null;
    if (!Number.isFinite(price) || price <= 0) return null;
    return { base: factor, price: Math.round(price * factor * 100) / 100 };
  };

  return (
    <form action={formAction} className="space-y-5">
      {product ? (
        <input type="hidden" name="productId" value={product.id} />
      ) : null}

      {state && !state.ok && !errors ? (
        <div className="rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2 text-[12px] text-destructive">
          {state.error}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="name">Nama Produk</Label>
          <Input
            id="name"
            name="name"
            defaultValue={product?.name}
            placeholder="Contoh: Kopi Arabika Gayo 250g"
            maxLength={120}
            required
            aria-invalid={Boolean(errors?.name)}
          />
          <FieldError messages={errors?.name} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="sku">SKU</Label>
          <Input
            id="sku"
            name="sku"
            defaultValue={product?.sku}
            placeholder="KOPI-GAYO-250"
            maxLength={40}
            required
            className="font-mono uppercase"
            aria-invalid={Boolean(errors?.sku)}
          />
          <p className="text-[10.5px] text-muted-foreground">
            Kode unik produk. Huruf akan otomatis menjadi kapital.
          </p>
          <FieldError messages={errors?.sku} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="unit">Satuan Dasar</Label>
          <Input
            id="unit"
            name="unit"
            defaultValue={product?.unit ?? "pcs"}
            onChange={(event) => setBaseUnit(event.target.value)}
            list="unit-options"
            placeholder="pcs"
            maxLength={20}
            required
            aria-invalid={Boolean(errors?.unit)}
          />
          <datalist id="unit-options">
            {UNITS.map((unit) => (
              <option key={unit} value={unit} />
            ))}
          </datalist>
          <FieldError messages={errors?.unit} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="categoryId">Kategori</Label>
          <Select
            name="categoryId"
            defaultValue={product?.categoryId ?? "none"}
          >
            <SelectTrigger id="categoryId" className="w-full">
              <SelectValue placeholder="Pilih kategori" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Tanpa kategori</SelectItem>
              {categories.map((category) => (
                <SelectItem key={category.id} value={category.id}>
                  {category.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldError messages={errors?.categoryId} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="minimumStock">Stok Minimum</Label>
          <Input
            id="minimumStock"
            name="minimumStock"
            type="number"
            min="0"
            step="0.001"
            defaultValue={product?.minimumStock ?? 5}
            required
            aria-invalid={Boolean(errors?.minimumStock)}
          />
          <p className="text-[10.5px] text-muted-foreground">
            Peringatan muncul saat stok mencapai angka ini.
          </p>
          <FieldError messages={errors?.minimumStock} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="purchasePrice">Harga Beli (HPP)</Label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[12px] text-muted-foreground">
              Rp
            </span>
            <Input
              id="purchasePrice"
              name="purchasePrice"
              type="number"
              min="0"
              step="0.01"
              defaultValue={product?.purchasePrice ?? ""}
              placeholder="0"
              className="pl-9"
              required
              aria-invalid={Boolean(errors?.purchasePrice)}
            />
          </div>
          <FieldError messages={errors?.purchasePrice} />
          {costingMethod !== "LAST_COST" ? (
            <p className="text-[10.5px] text-muted-foreground">
              Referensi harga beli terakhir — bukan dasar perhitungan costing{" "}
              {costingMethod === "FIFO" ? "FIFO" : "Rata-rata"}.
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="sellingPrice">Harga Jual</Label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[12px] text-muted-foreground">
              Rp
            </span>
            <Input
              id="sellingPrice"
              name="sellingPrice"
              type="number"
              min="0"
              step="0.01"
              defaultValue={product?.sellingPrice ?? ""}
              onChange={(event) => setSellingPrice(event.target.value)}
              placeholder="0"
              className="pl-9"
              required
              aria-invalid={Boolean(errors?.sellingPrice)}
            />
          </div>
          <FieldError messages={errors?.sellingPrice} />
        </div>

        {!isEdit ? (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="stockQuantity">Stok Awal</Label>
            <Input
              id="stockQuantity"
              name="stockQuantity"
              type="number"
              min="0"
              step="0.001"
              defaultValue={0}
              required
              aria-invalid={Boolean(errors?.stockQuantity)}
            />
            <p className="flex items-start gap-1 text-[10.5px] text-muted-foreground">
              <Info className="mt-0.5 size-3 shrink-0" />
              Stok awal akan tercatat sebagai pergerakan stok masuk. Setelah
              produk dibuat, gunakan penyesuaian stok untuk mengubah jumlahnya.
            </p>
            <FieldError messages={errors?.stockQuantity} />
          </div>
        ) : null}
      </div>

      <input type="hidden" name="unitsJson" value={unitsJson} />

      <div className="rounded-xl border border-border/80">
        <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
          <div>
            <p className="text-[13px] font-semibold">Satuan Bertingkat</p>
            <p className="text-[10.5px] text-muted-foreground">
              Satuan tambahan di luar satuan dasar ({baseUnit || "…"}). 1{" "}
              {`satuan`} = faktor × satuan dasar. Stok selalu dicatat dalam
              satuan dasar.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() =>
              setUnitRows((rows) => [
                ...rows,
                {
                  unit: "",
                  conversionFactor: "",
                  sellingPriceOverride: "",
                  isActive: true,
                },
              ])
            }
          >
            <Plus className="size-3.5" />
            Tambah Satuan
          </Button>
        </div>

        {unitRows.length === 0 ? (
          <p className="px-4 py-4 text-[11.5px] text-muted-foreground">
            Belum ada satuan tambahan. Produk hanya dijual dalam satuan dasar.
          </p>
        ) : (
          <ul className="divide-y divide-border/60">
            {unitRows.map((row, index) => {
              const preview = baseFactorPreview(row.conversionFactor);
              return (
                <li
                  key={row.id ?? `new-${index}`}
                  className="grid gap-2 px-4 py-3 sm:grid-cols-[1fr_110px_140px_auto] sm:items-end"
                >
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">Nama Satuan</Label>
                    <Input
                      value={row.unit}
                      onChange={(event) =>
                        updateUnitRow(index, { unit: event.target.value })
                      }
                      placeholder="Contoh: karton"
                      maxLength={20}
                      className="h-8 text-[12px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">
                      Faktor (= {baseUnit || "satuan dasar"})
                    </Label>
                    <Input
                      value={row.conversionFactor}
                      onChange={(event) =>
                        updateUnitRow(index, {
                          conversionFactor: event.target.value,
                        })
                      }
                      type="number"
                      min="0"
                      step="0.000001"
                      placeholder="12"
                      className="h-8 text-[12px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">
                      Harga Jual Override (opsional)
                    </Label>
                    <Input
                      value={row.sellingPriceOverride}
                      onChange={(event) =>
                        updateUnitRow(index, {
                          sellingPriceOverride: event.target.value,
                        })
                      }
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder={
                        preview
                          ? formatIDR(preview.price)
                          : "Otomatis"
                      }
                      className="h-8 text-[12px]"
                    />
                  </div>
                  <div className="flex items-center gap-2 sm:pb-1">
                    <label className="flex cursor-pointer items-center gap-1.5 text-[10.5px] text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={row.isActive}
                        onChange={(event) =>
                          updateUnitRow(index, {
                            isActive: event.target.checked,
                          })
                        }
                        className="size-3 accent-primary"
                      />
                      Aktif
                    </label>
                    <button
                      type="button"
                      onClick={() => removeUnitRow(index)}
                      className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-destructive"
                      aria-label="Hapus satuan"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                  {preview ? (
                    <p className="text-[10px] text-muted-foreground sm:col-span-4">
                      1 {row.unit || "satuan"} = {formatQuantity(preview.base, baseUnit || "")} ·
                      estimasi harga jual {formatIDR(preview.price)}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        <FieldError messages={errors?.units} />
      </div>

      <div className="grid gap-4 rounded-xl border border-border/80 p-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="taxCategory">Kategori Pajak (PPN)</Label>
          <Select
            name="taxCategory"
            defaultValue={product?.taxCategory ?? "STANDARD"}
          >
            <SelectTrigger id="taxCategory" className="h-9">
              <SelectValue placeholder="Pilih kategori…" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="STANDARD">Baku (PPN 11%)</SelectItem>
              <SelectItem value="LUXURY">Mewah (PPN 12%)</SelectItem>
              <SelectItem value="EXEMPT">Bebas PPN</SelectItem>
              <SelectItem value="NON_TAXABLE">Tidak kena PPN</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-[10.5px] text-muted-foreground">
            Hanya berlaku jika perusahaan berstatus PKP. Perubahan tidak
            menghitung ulang transaksi lama.
          </p>
        </div>
        <label className="flex w-fit cursor-pointer items-center gap-2 self-end rounded-lg border border-border bg-muted/30 px-3 py-2">
          <input
            type="checkbox"
            name="priceIncludesVat"
            defaultChecked={product?.priceIncludesVat ?? false}
            className="size-3.5 accent-primary"
          />
          <span className="text-[12px] font-medium">Harga sudah termasuk PPN</span>
        </label>
      </div>

      <label className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2">
        <input
          type="checkbox"
          name="isActive"
          defaultChecked={product?.isActive ?? true}
          className="size-3.5 accent-primary"
        />
        <span className="text-[12px] font-medium">Produk aktif</span>
        <span className="text-[10.5px] text-muted-foreground">
          (dapat dijual di POS)
        </span>
      </label>

      <div className="flex items-center justify-end gap-2 border-t border-border/70 pt-4">
        <Button asChild variant="ghost" size="sm">
          <Link href={product ? `/inventory/${product.id}` : "/inventory"}>
            Batal
          </Link>
        </Button>
        <SubmitButton size="sm" pendingText="Menyimpan…">
          {isEdit ? "Simpan Perubahan" : "Tambah Produk"}
        </SubmitButton>
      </div>
    </form>
  );
}
