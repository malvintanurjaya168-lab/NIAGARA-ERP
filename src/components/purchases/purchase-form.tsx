"use client";

import { useActionState, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Package, Plus, ShoppingCart, Trash2 } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { SectionCard } from "@/components/shared/section-card";
import { SubmitButton } from "@/components/shared/submit-button";
import {
  createPurchaseAction,
  updatePurchaseAction,
} from "@/lib/actions/purchases";
import type { ActionResult } from "@/lib/errors";
import type { WarehouseOption } from "@/lib/queries/warehouses";
import type {
  PurchaseProductOption,
  PurchaseSupplierOption,
} from "@/lib/queries/purchases";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";
import { formatIDR, formatQuantity } from "@/lib/format";

interface PurchaseLine {
  key: number;
  productId: string;
  unitId: string;
  quantity: string;
  purchasePrice: string;
}

export interface PurchaseFormInitial {
  purchaseId: string;
  supplierId: string;
  warehouseId: string;
  note: string;
  expectedAt: string;
  items: {
    productId: string;
    quantity: number;
    unitLabel: string;
    purchasePrice: number;
  }[];
}

let lineKey = 0;

function unitIdForLabel(
  product: PurchaseProductOption | undefined,
  label: string,
): string {
  if (!product) return "";
  if (label === product.unit) return "";
  return product.units.find((unit) => unit.unit === label)?.id ?? "";
}

export function PurchaseForm({
  suppliers,
  warehouses,
  products,
  initial,
}: {
  suppliers: PurchaseSupplierOption[];
  warehouses: WarehouseOption[];
  products: PurchaseProductOption[];
  initial?: PurchaseFormInitial;
}) {
  const router = useRouter();
  const [supplierId, setSupplierId] = useState(initial?.supplierId ?? "");
  const [warehouseId, setWarehouseId] = useState(
    initial?.warehouseId ?? warehouses.find((w) => w.isDefault)?.id ?? "",
  );
  const [note, setNote] = useState(initial?.note ?? "");
  const [expectedAt, setExpectedAt] = useState(initial?.expectedAt ?? "");
  const [lines, setLines] = useState<PurchaseLine[]>(() => {
    if (initial && initial.items.length > 0) {
      return initial.items.map((item) => {
        const product = products.find((p) => p.id === item.productId);
        return {
          key: ++lineKey,
          productId: item.productId,
          unitId: unitIdForLabel(product, item.unitLabel),
          quantity: String(item.quantity),
          purchasePrice: String(item.purchasePrice),
        };
      });
    }
    return [{ key: ++lineKey, productId: "", unitId: "", quantity: "", purchasePrice: "" }];
  });

  const action = initial ? updatePurchaseAction : createPurchaseAction;
  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(action, undefined);

  useActionFeedback(state, {
    onSuccess: () => {
      const id = state && state.ok ? state.id : undefined;
      router.push(id ? `/purchases/${id}` : "/purchases");
      router.refresh();
    },
  });

  const productMap = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products],
  );

  const validLines = lines.filter(
    (line) =>
      line.productId &&
      Number(line.quantity) > 0 &&
      Number(line.purchasePrice) >= 0 &&
      line.purchasePrice !== "",
  );

  const duplicateProduct = useMemo(() => {
    const seen = new Set<string>();
    for (const line of validLines) {
      if (seen.has(line.productId)) return true;
      seen.add(line.productId);
    }
    return false;
  }, [validLines]);

  const totalAmount = useMemo(() => {
    return validLines.reduce((sum, line) => {
      return sum + Number(line.quantity) * Number(line.purchasePrice || 0);
    }, 0);
  }, [validLines]);

  const canSubmit =
    Boolean(supplierId) &&
    Boolean(warehouseId) &&
    validLines.length > 0 &&
    !duplicateProduct &&
    suppliers.length > 0 &&
    warehouses.length > 0;

  function updateLine(key: number, patch: Partial<PurchaseLine>) {
    setLines((previous) =>
      previous.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  }

  function addLine() {
    setLines((previous) => [
      ...previous,
      { key: ++lineKey, productId: "", unitId: "", quantity: "", purchasePrice: "" },
    ]);
  }

  function removeLine(key: number) {
    setLines((previous) =>
      previous.length > 1
        ? previous.filter((line) => line.key !== key)
        : previous,
    );
  }

  function factorFor(productId: string, unitId: string): number {
    if (!unitId) return 1;
    const unit = productMap
      .get(productId)
      ?.units.find((entry) => entry.id === unitId);
    return unit?.conversionFactor ?? 1;
  }

  const itemsJson = JSON.stringify(
    validLines.map((line) => ({
      productId: line.productId,
      quantity: Number(line.quantity),
      ...(line.unitId ? { unitId: line.unitId } : {}),
      purchasePrice: Number(line.purchasePrice),
    })),
  );

  return (
    <form action={formAction} className="space-y-4">
      {initial ? (
        <input type="hidden" name="purchaseId" value={initial.purchaseId} />
      ) : null}
      <input type="hidden" name="supplierId" value={supplierId} />
      <input type="hidden" name="warehouseId" value={warehouseId} />
      <input type="hidden" name="note" value={note} />
      <input type="hidden" name="expectedAt" value={expectedAt} />
      <input type="hidden" name="items" value={itemsJson} />

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title="Informasi Pesanan">
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Pemasok</Label>
              <Select value={supplierId} onValueChange={setSupplierId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Pilih pemasok" />
                </SelectTrigger>
                <SelectContent>
                  {suppliers.map((supplier) => (
                    <SelectItem key={supplier.id} value={supplier.id}>
                      {supplier.code ? `${supplier.code} — ` : ""}
                      {supplier.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Gudang Tujuan</Label>
              <Select value={warehouseId} onValueChange={setWarehouseId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Pilih gudang" />
                </SelectTrigger>
                <SelectContent>
                  {warehouses.map((warehouse) => (
                    <SelectItem key={warehouse.id} value={warehouse.id}>
                      {warehouse.code} — {warehouse.name}
                      {warehouse.isDefault ? " (Default)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="purchase-expected-at" className="flex items-center gap-1.5">
                  <CalendarClock className="size-3.5" />
                  Perkiraan Tiba
                </Label>
                <Input
                  id="purchase-expected-at"
                  type="date"
                  value={expectedAt}
                  onChange={(event) => setExpectedAt(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="purchase-note">Catatan</Label>
                <Textarea
                  id="purchase-note"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Contoh: PO dari supplier utama…"
                  rows={2}
                  maxLength={500}
                />
              </div>
            </div>
          </div>
        </SectionCard>

        <SectionCard
          title="Item Pembelian"
          description="Harga beli diisi per satuan yang dipilih."
        >
          <div className="space-y-2">
            {lines.map((line) => {
              const product = productMap.get(line.productId);
              const qty = Number(line.quantity);
              const price = Number(line.purchasePrice);
              const factor = factorFor(line.productId, line.unitId);
              const baseQty = qty * factor;
              const baseUnitPrice =
                price > 0 ? price / factor : 0;
              const lineTotal = qty * (Number.isFinite(price) ? price : 0);
              return (
                <div
                  key={line.key}
                  className="space-y-1.5 rounded-lg border border-border/60 p-2.5"
                >
                  <div className="grid grid-cols-[1fr_88px_100px_88px_28px] items-center gap-2">
                    <div className="min-w-0">
                      <Select
                        value={line.productId}
                        onValueChange={(value) =>
                          updateLine(line.key, {
                            productId: value,
                            unitId: "",
                            purchasePrice:
                              productMap.get(value)?.purchasePrice.toString() ??
                              "",
                          })
                        }
                      >
                        <SelectTrigger className="h-9 w-full text-[12px]">
                          <SelectValue placeholder="Pilih produk" />
                        </SelectTrigger>
                        <SelectContent>
                          {products.map((option) => (
                            <SelectItem key={option.id} value={option.id}>
                              {option.sku} — {option.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <Input
                      type="number"
                      min="0"
                      step="0.001"
                      inputMode="decimal"
                      value={line.quantity}
                      onChange={(event) =>
                        updateLine(line.key, { quantity: event.target.value })
                      }
                      placeholder="Qty"
                      className="h-9 text-[12px]"
                      aria-label="Jumlah"
                    />
                    {product && product.units.length > 0 ? (
                      <Select
                        value={line.unitId || "base"}
                        onValueChange={(value) =>
                          updateLine(line.key, {
                            unitId: value === "base" ? "" : value,
                          })
                        }
                      >
                        <SelectTrigger
                          className="h-9 w-full text-[11px]"
                          aria-label="Satuan"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="base">{product.unit}</SelectItem>
                          {product.units.map((unit) => (
                            <SelectItem key={unit.id} value={unit.id}>
                              {unit.unit}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="text-[10.5px] text-muted-foreground">
                        {product?.unit ?? ""}
                      </span>
                    )}
                    <Input
                      type="number"
                      min="0"
                      step="1"
                      inputMode="decimal"
                      value={line.purchasePrice}
                      onChange={(event) =>
                        updateLine(line.key, {
                          purchasePrice: event.target.value,
                        })
                      }
                      placeholder="Harga"
                      className="h-9 text-[12px]"
                      aria-label="Harga beli per satuan"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7 text-muted-foreground hover:text-destructive"
                      onClick={() => removeLine(line.key)}
                      disabled={lines.length <= 1}
                      aria-label="Hapus baris"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                  {line.productId ? (
                    <p className="pl-1 text-[10px] text-muted-foreground">
                      = {formatQuantity(baseQty, product?.unit ?? "")} · @{" "}
                      {formatIDR(baseUnitPrice)}/{product?.unit ?? "satuan"} ·{" "}
                      {formatIDR(lineTotal)}
                    </p>
                  ) : null}
                </div>
              );
            })}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1 text-[11.5px]"
              onClick={addLine}
            >
              <Plus className="size-3.5" />
              Tambah Produk
            </Button>

            {duplicateProduct ? (
              <p className="text-[11px] font-medium text-destructive">
                Setiap produk hanya boleh muncul satu kali. Gabungkan jumlahnya
                dalam satu baris.
              </p>
            ) : null}
          </div>
        </SectionCard>
      </div>

      <SectionCard title="Ringkasan">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
            <ShoppingCart className="size-4" />
            <Package className="size-4" />
            <span>
              {validLines.length} produk · Total barang:{" "}
              <span className="font-semibold text-foreground">
                {formatIDR(totalAmount)}
              </span>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <SubmitButton
              size="sm"
              pendingText="Menyimpan…"
              disabled={!canSubmit}
            >
              {initial ? "Simpan Perubahan" : "Buat Draft Pembelian"}
            </SubmitButton>
          </div>
        </div>
        {suppliers.length === 0 ? (
          <p className="mt-2 text-[11px] text-muted-foreground">
            Belum ada pemasok aktif. Tambahkan mitra bertipe Pemasok atau
            Keduanya di halaman Mitra Usaha.
          </p>
        ) : warehouses.length === 0 ? (
          <p className="mt-2 text-[11px] text-muted-foreground">
            Belum ada gudang aktif. Buat gudang terlebih dahulu.
          </p>
        ) : null}
      </SectionCard>
    </form>
  );
}
