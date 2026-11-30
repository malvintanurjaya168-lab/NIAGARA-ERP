import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  CalendarClock,
  Handshake,
  PackageCheck,
  Send,
  StickyNote,
  Truck,
  UserRound,
  Warehouse,
} from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import { getPurchaseDetail } from "@/lib/queries/purchases";
import { PurchaseDetailActions } from "@/components/purchases/purchase-detail-actions";
import {
  PURCHASE_STATUS_LABELS,
  PurchaseStatusBadge,
} from "@/components/purchases/purchase-explorer";
import {
  formatDate,
  formatDateTime,
  formatIDR,
  formatQuantity,
} from "@/lib/format";

export const metadata: Metadata = { title: "Detail Pembelian" };

export const dynamic = "force-dynamic";

export default async function PurchaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePagePermission("purchases.view");
  const canManage = can(user.role, "purchases.manage");
  const { id } = await params;
  const purchase = await getPurchaseDetail(user.companyId, id);

  if (!purchase) notFound();

  const isCancelled = purchase.status === "CANCELLED";

  return (
    <div>
      <PageHeader
        eyebrow="Pembelian"
        title={purchase.purchaseNumber}
        description={`${formatDateTime(purchase.createdAt)} · oleh ${purchase.createdByName}`}
        actions={
          <div className="flex items-center gap-2">
            <PurchaseDetailActions purchase={purchase} canManage={canManage} />
            <Button asChild variant="ghost" size="sm" className="gap-1.5">
              <Link href="/purchases">
                <ArrowLeft className="size-3.5" />
                Kembali
              </Link>
            </Button>
          </div>
        }
      />

      {isCancelled ? (
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-border bg-muted/50 px-4 py-3">
          <Ban className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div>
            <p className="text-[12.5px] font-semibold">
              Pembelian dibatalkan — {PURCHASE_STATUS_LABELS[purchase.status]}
            </p>
            <p className="mt-0.5 text-[11.5px] text-muted-foreground">
              {purchase.cancelledAt
                ? `Dibatalkan ${formatDateTime(purchase.cancelledAt)}`
                : ""}
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-3">
        <SectionCard
          className="xl:col-span-2"
          title="Rincian Pesanan"
          description="Produk yang dipesan beserta jumlah dan harga."
          action={<PurchaseStatusBadge status={purchase.status} />}
          contentClassName="p-0 sm:p-0"
        >
          <div className="overflow-x-auto px-4 py-3">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-[10.5px] uppercase tracking-wide">
                    Produk
                  </TableHead>
                  <TableHead className="text-[10.5px] uppercase tracking-wide">
                    Dipesan
                  </TableHead>
                  <TableHead className="text-right text-[10.5px] uppercase tracking-wide">
                    Harga/Sat
                  </TableHead>
                  <TableHead className="text-right text-[10.5px] uppercase tracking-wide">
                    Diterima
                  </TableHead>
                  <TableHead className="text-right text-[10.5px] uppercase tracking-wide">
                    Sisa
                  </TableHead>
                  <TableHead className="text-right text-[10.5px] uppercase tracking-wide">
                    Total
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {purchase.items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <p className="text-[12px] font-medium">
                        {item.sku} — {item.name}
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        @{formatIDR(item.baseUnitPrice)}/{item.baseUnit}
                      </p>
                    </TableCell>
                    <TableCell className="text-[12px] tabular-nums">
                      {formatQuantity(item.enteredQuantity, item.unitSnapshot)}
                      <span className="block text-[10px] text-muted-foreground">
                        = {formatQuantity(item.baseQuantity, item.baseUnit)}
                      </span>
                    </TableCell>
                    <TableCell className="text-right text-[11.5px] tabular-nums">
                      {formatIDR(item.purchasePrice)}
                      <span className="block text-[10px] text-muted-foreground">
                        /{item.unitSnapshot}
                      </span>
                    </TableCell>
                    <TableCell className="text-right text-[12px] font-medium tabular-nums">
                      {formatQuantity(
                        item.receivedBaseQuantity,
                        item.baseUnit,
                      )}
                    </TableCell>
                    <TableCell className="text-right text-[12px] tabular-nums">
                      {formatQuantity(
                        item.remainingBaseQuantity,
                        item.baseUnit,
                      )}
                    </TableCell>
                    <TableCell className="text-right text-[12px] font-medium tabular-nums">
                      {formatIDR(item.lineTotal)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex items-center justify-between border-t border-border/70 px-4 py-3">
            <span className="text-[11.5px] text-muted-foreground">
              Total nilai pesanan
            </span>
            <span className="text-[13px] font-semibold tabular-nums">
              {formatIDR(purchase.totalAmount)}
            </span>
          </div>
        </SectionCard>

        <div className="space-y-4">
          <SectionCard title="Informasi Pembelian">
            <div className="space-y-3">
              <InfoRow icon={<Handshake className="size-3.5" />} label="Pemasok">
                <span className="text-right">
                  {purchase.supplier.name}
                  {purchase.supplier.code
                    ? ` (${purchase.supplier.code})`
                    : ""}
                </span>
              </InfoRow>
              <InfoRow icon={<Warehouse className="size-3.5" />} label="Gudang">
                {purchase.warehouse.code} — {purchase.warehouse.name}
              </InfoRow>
              <InfoRow
                icon={<Truck className="size-3.5" />}
                label="Perkiraan Tiba"
              >
                {purchase.expectedAt ? formatDate(purchase.expectedAt) : "—"}
              </InfoRow>
              <InfoRow
                icon={<CalendarClock className="size-3.5" />}
                label="Dibuat"
              >
                {formatDateTime(purchase.createdAt)}
              </InfoRow>
              {purchase.orderedAt ? (
                <InfoRow icon={<Send className="size-3.5" />} label="Dipesan">
                  {formatDateTime(purchase.orderedAt)}
                </InfoRow>
              ) : null}
              {purchase.receivedAt ? (
                <InfoRow
                  icon={<PackageCheck className="size-3.5" />}
                  label="Diterima Penuh"
                >
                  {formatDateTime(purchase.receivedAt)}
                </InfoRow>
              ) : null}
              <InfoRow icon={<UserRound className="size-3.5" />} label="Oleh">
                {purchase.createdByName}
              </InfoRow>
              {purchase.note ? (
                <InfoRow icon={<StickyNote className="size-3.5" />} label="Catatan">
                  <span className="text-right">{purchase.note}</span>
                </InfoRow>
              ) : null}
            </div>
          </SectionCard>

          <SectionCard
            title="Riwayat Penerimaan"
            description={`${purchase.receipts.length} penerimaan tercatat.`}
          >
            {purchase.receipts.length === 0 ? (
              <p className="text-[11.5px] text-muted-foreground">
                Belum ada barang yang diterima.
              </p>
            ) : (
              <ul className="space-y-3">
                {purchase.receipts.map((receipt) => (
                  <li
                    key={receipt.id}
                    className="rounded-lg border border-border/60 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-medium text-primary">
                        {receipt.receiptNumber}
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {formatDateTime(receipt.receivedAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                      oleh {receipt.receivedByName}
                    </p>
                    <ul className="mt-1.5 space-y-0.5">
                      {receipt.items.map((item, index) => {
                        const purchaseItem = purchase.items.find(
                          (candidate) => candidate.id === item.purchaseItemId,
                        );
                        return (
                          <li
                            key={index}
                            className="flex items-center justify-between gap-2 text-[10.5px]"
                          >
                            <span className="truncate text-muted-foreground">
                              {purchaseItem
                                ? `${purchaseItem.sku} — ${purchaseItem.name}`
                                : item.unitSnapshot}
                            </span>
                            <span className="shrink-0 tabular-nums">
                              {formatQuantity(
                                item.enteredQuantity,
                                item.unitSnapshot,
                              )}{" "}
                              (= {formatQuantity(item.baseQuantity, purchaseItem?.baseUnit ?? "")})
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    {receipt.note ? (
                      <p className="mt-1.5 border-t border-border/50 pt-1.5 text-[10.5px] text-muted-foreground">
                        {receipt.note}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>
    </div>
  );
}

function InfoRow({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
        {icon}
        {label}
      </span>
      <span className="text-right text-[12px] font-medium">{children}</span>
    </div>
  );
}
