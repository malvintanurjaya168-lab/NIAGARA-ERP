import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, CreditCard } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { StockCardFilters } from "./stock-card-filters";
import { requirePagePermission } from "@/lib/auth-guards";
import {
  getProductOptions,
  getStockCard,
} from "@/lib/queries/stock-card";
import { getActiveWarehouseOptions } from "@/lib/queries/stock-opname";
import {
  MOVEMENT_LABELS,
  MOVEMENT_TONES,
  STOCK_MOVEMENT_FILTERS,
  type StockMovementFilter,
} from "@/lib/constants";
import { resolvePeriod } from "@/lib/periods";
import { formatDateTime, formatQuantity } from "@/lib/format";

export const metadata: Metadata = { title: "Kartu Stok" };

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function single(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export default async function StockCardPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requirePagePermission("inventory.movements");
  const params = await searchParams;

  const q = single(params.q);
  const productId = single(params.product);
  const warehouseId = single(params.warehouse);
  const rawType = single(params.type);
  const type = STOCK_MOVEMENT_FILTERS.includes(rawType as StockMovementFilter)
    ? (rawType as StockMovementFilter)
    : "all";
  const parsedPage = Number.parseInt(single(params.page), 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  // Stock card defaults to the full movement history; a period preset or
  // custom range narrows it. "all" is handled here because resolvePeriod has
  // no such preset.
  const presetParam = single(params.period) || "all";
  const range =
    presetParam === "all"
      ? { preset: "all" as const, fromKey: "", toKey: "", from: undefined as Date | undefined, to: undefined as Date | undefined }
      : resolvePeriod({
          preset: presetParam,
          from: single(params.from),
          to: single(params.to),
          fiscalYearStartMonth: user.company.fiscalYearStartMonth,
        });

  const [products, warehouses] = await Promise.all([
    getProductOptions(user.companyId),
    getActiveWarehouseOptions(user.companyId, user),
  ]);

  const validProduct = products.some((p) => p.id === productId)
    ? productId
    : "";
  const validWarehouse = warehouses.some((w) => w.id === warehouseId)
    ? warehouseId
    : "";

  const card = validProduct
    ? await getStockCard({
        companyId: user.companyId,
        user,
        productId: validProduct,
        warehouseId: validWarehouse || undefined,
        from: range.from,
        to: range.to,
        type,
        q: q || undefined,
        page,
      })
    : null;

  function buildHref(target: number): string {
    const query = new URLSearchParams();
    if (validProduct) query.set("product", validProduct);
    if (validWarehouse) query.set("warehouse", validWarehouse);
    if (range.preset !== "all") query.set("period", range.preset);
    if (range.preset === "custom") {
      query.set("from", range.fromKey);
      query.set("to", range.toKey);
    }
    if (type !== "all") query.set("type", type);
    if (q) query.set("q", q);
    if (target > 1) query.set("page", String(target));
    const qs = query.toString();
    return qs ? `/inventory/stock-card?${qs}` : "/inventory/stock-card";
  }

  const product = card?.product ?? products.find((p) => p.id === validProduct);

  return (
    <div>
      <PageHeader
        eyebrow="Audit persediaan"
        title="Kartu Stok"
        description="Buku stok per produk: saldo awal, setiap pergerakan, dan saldo berjalan. Data bersifat hanya-baca."
        actions={
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link href="/inventory/movements">
              <ArrowLeft className="size-3.5" />
              Riwayat Pergerakan
            </Link>
          </Button>
        }
      />

      <SectionCard
        title="Kartu Stok Produk"
        description={
          product
            ? `${product.name} (${product.sku}) — satuan ${product.unit}.`
            : "Pilih produk untuk melihat kartu stok."
        }
        contentClassName="space-y-4"
      >
        <StockCardFilters
          q={q}
          period={range.preset}
          from={range.fromKey}
          to={range.toKey}
          product={validProduct}
          warehouse={validWarehouse}
          type={type}
          products={products}
          warehouses={warehouses}
        />

        {!card ? (
          <EmptyState
            icon={<CreditCard className="size-6" />}
            title="Pilih produk"
            description="Kartu stok menampilkan saldo awal dan riwayat pergerakan untuk satu produk pada rentang tanggal terpilih."
          />
        ) : card.items.length === 0 && card.total === 0 ? (
          <EmptyState
            title="Belum ada pergerakan stok"
            description="Produk ini belum memiliki catatan pergerakan pada filter yang dipilih."
          />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
                <p className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
                  Saldo Awal
                </p>
                <p className="text-[15px] font-semibold tabular-nums">
                  {formatQuantity(card.openingBalance, product?.unit)}
                </p>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
                <p className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
                  Mutasi pada Periode
                </p>
                <p className="text-[15px] font-semibold tabular-nums">
                  {card.total}
                </p>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
                <p className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
                  Saldo Akhir Periode
                </p>
                <p className="text-[15px] font-semibold tabular-nums">
                  {formatQuantity(card.closingBalance, product?.unit)}
                </p>
              </div>
            </div>

            {card.hasUnassignedWarehouseMovements ? (
              <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-700">
                Beberapa mutasi lama tidak memiliki referensi gudang dan
                ditampilkan pada filter &quot;Semua gudang&quot;.
              </p>
            ) : null}

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Waktu</TableHead>
                    <TableHead>Jenis</TableHead>
                    <TableHead>Referensi</TableHead>
                    <TableHead>Gudang</TableHead>
                    <TableHead className="text-right">Masuk</TableHead>
                    <TableHead className="text-right">Keluar</TableHead>
                    <TableHead className="text-right">Penyesuaian</TableHead>
                    <TableHead className="text-right">Saldo</TableHead>
                    <TableHead>Oleh</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {card.items.map((movement) => (
                    <TableRow key={movement.id}>
                      <TableCell className="whitespace-nowrap text-[11px] text-muted-foreground">
                        {formatDateTime(movement.createdAt)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={`border text-[9px] font-medium ${
                            MOVEMENT_TONES[movement.movementType] ?? ""
                          }`}
                        >
                          {MOVEMENT_LABELS[movement.movementType] ??
                            movement.movementType}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-[220px]">
                        <span className="line-clamp-2 text-[11px]">
                          {movement.reason}
                        </span>
                        {movement.referenceId ? (
                          <p className="mt-0.5 font-mono text-[9.5px] text-muted-foreground">
                            {movement.referenceType ?? "REF"} ·{" "}
                            {movement.referenceId.slice(0, 8)}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-[11px]">
                        {movement.warehouseName ?? (
                          <span className="text-muted-foreground">
                            Tanpa gudang
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-[11.5px] tabular-nums text-emerald-600">
                        {movement.quantityDelta > 0
                          ? formatQuantity(movement.quantityDelta, product?.unit)
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right text-[11.5px] tabular-nums text-rose-600">
                        {movement.quantityDelta < 0
                          ? formatQuantity(
                              -movement.quantityDelta,
                              product?.unit,
                            )
                          : "—"}
                      </TableCell>
                      <TableCell
                        className={`text-right text-[11.5px] font-medium tabular-nums ${
                          movement.quantityDelta > 0
                            ? "text-emerald-600"
                            : movement.quantityDelta < 0
                              ? "text-rose-600"
                              : "text-muted-foreground"
                        }`}
                      >
                        {movement.quantityDelta > 0
                          ? "+"
                          : movement.quantityDelta < 0
                            ? "−"
                            : ""}
                        {formatQuantity(
                          Math.abs(movement.quantityDelta),
                          product?.unit,
                        )}
                      </TableCell>
                      <TableCell className="text-right text-[11.5px] font-semibold tabular-nums">
                        {formatQuantity(movement.runningBalance, product?.unit)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-[11px] text-muted-foreground">
                        {movement.createdBy}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <Pagination
              page={card.page}
              pageCount={card.pageCount}
              total={card.total}
              pageSize={card.pageSize}
              buildHref={buildHref}
            />
          </>
        )}
      </SectionCard>
    </div>
  );
}
