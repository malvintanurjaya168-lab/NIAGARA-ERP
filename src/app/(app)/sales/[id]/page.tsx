import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Anchor,
  ArrowLeft,
  Ban,
  Building2,
  CalendarClock,
  CreditCard,
  Download,
  FileClock,
  ReceiptText,
  ShieldCheck,
  UserRound,
  Warehouse,
} from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { SaleStatusBadge } from "@/components/shared/badges";
import { Button } from "@/components/ui/button";
import { VoidSaleDialog } from "@/components/sales/void-sale-dialog";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import { getSaleDetail } from "@/lib/queries/sales";
import { listInvoiceVersions } from "@/lib/invoices/queries";
import { listDocumentAnchors } from "@/lib/invoices/anchors";
import { AnchorRegisterButton } from "@/components/invoices/anchor-register-button";
import { PAYMENT_LABELS } from "@/lib/constants";
import {
  formatDateTime,
  formatIDR,
  formatNumber,
  formatQuantity,
} from "@/lib/format";

export const metadata: Metadata = { title: "Detail Transaksi" };

export const dynamic = "force-dynamic";

export default async function SaleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePagePermission("sales.view");
  const { id } = await params;
  const sale = await getSaleDetail(user.companyId, id, {
    userId: user.id,
    viewAll: can(user.role, "sales.viewAll"),
  });

  if (!sale) notFound();

  const canVoid = can(user.role, "sales.void") && sale.status === "COMPLETED";
  const canSeeCosts = can(user.role, "costs.view");
  const canInvoice = can(user.role, "sales.invoice");
  const invoiceVersions = canInvoice
    ? await listInvoiceVersions(user.companyId, sale.id)
    : [];
  const documentAnchors = canInvoice
    ? await listDocumentAnchors(user.companyId, sale.id)
    : [];
  const anchorByVersionId = new Map(
    documentAnchors.map((a) => [a.documentVersionId, a]),
  );

  return (
    <div>
      <PageHeader
        eyebrow="Transaksi"
        title={sale.transactionNumber}
        description={`${formatDateTime(sale.soldAt)} · Diproses oleh ${sale.cashierName}`}
        actions={
          <>
            <Button asChild variant="ghost" size="sm" className="gap-1.5">
              <Link href="/sales">
                <ArrowLeft className="size-3.5" />
                Kembali
              </Link>
            </Button>
            {canInvoice ? (
              <Button asChild variant="outline" size="sm" className="gap-1.5">
                <a href={`/sales/${sale.id}/invoice`} download>
                  <Download className="size-3.5" />
                  Invoice PDF
                </a>
              </Button>
            ) : null}
            {canVoid ? (
              <VoidSaleDialog
                saleId={sale.id}
                transactionNumber={sale.transactionNumber}
              />
            ) : null}
          </>
        }
      />

      {sale.status === "VOIDED" ? (
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-rose-500/25 bg-rose-500/5 px-4 py-3">
          <Ban className="mt-0.5 size-4 shrink-0 text-rose-600" />
          <div>
            <p className="text-[12.5px] font-semibold text-rose-700">
              Transaksi dibatalkan
            </p>
            <p className="mt-0.5 text-[11.5px] text-rose-700/80">
              {sale.voidedAt ? `Dibatalkan ${formatDateTime(sale.voidedAt)}` : ""}
              {sale.voidedByName ? ` oleh ${sale.voidedByName}` : ""}
              {sale.voidReason ? ` — “${sale.voidReason}”` : ""}
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-3">
        <SectionCard
          className="xl:col-span-2"
          title="Rincian Transaksi"
          description="Snapshot harga dan produk pada saat transaksi terjadi."
          action={<SaleStatusBadge status={sale.status} />}
          contentClassName="p-0 sm:p-0"
        >
          <div className="border-b border-border/70 px-4 py-4">
            <div className="flex items-start gap-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/8 text-primary">
                <Building2 className="size-4" />
              </span>
              <div>
                <p className="text-[13px] font-semibold">{sale.company.name}</p>
                {sale.company.address ? (
                  <p className="text-[11px] text-muted-foreground">
                    {sale.company.address}
                  </p>
                ) : null}
                <p className="text-[11px] text-muted-foreground">
                  {[sale.company.phone, sale.company.contactEmail]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto px-4 py-3">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Produk</th>
                  <th className="py-2 pr-3 text-right font-medium">Harga</th>
                  <th className="py-2 pr-3 text-right font-medium">Qty</th>
                  <th className="py-2 text-right font-medium">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {sale.items.map((item) => (
                  <tr
                    key={item.id}
                    className="border-b border-border/50 last:border-0"
                  >
                    <td className="py-2.5 pr-3">
                      <p className="text-[12px] font-medium">{item.name}</p>
                      <p className="font-mono text-[9.5px] text-muted-foreground">
                        {item.sku}
                      </p>
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 text-right text-[11.5px] tabular-nums">
                      {formatIDR(item.sellingPrice)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 text-right text-[11.5px] tabular-nums text-muted-foreground">
                      {formatQuantity(item.quantity, item.unit)}
                      {item.conversionFactorSnapshot !== 1
                        ? ` (= ${formatQuantity(item.baseQuantity)} ${item.baseUnit})`
                        : ""}
                    </td>
                    <td className="whitespace-nowrap py-2.5 text-right text-[11.5px] font-medium tabular-nums">
                      {formatIDR(item.subtotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="border-t border-border/70 px-4 py-3">
            <div className="ml-auto flex max-w-[240px] items-center justify-between">
              <span className="text-[12px] text-muted-foreground">Total</span>
              <span className="text-[18px] font-semibold tracking-tight tabular-nums">
                {formatIDR(sale.totalAmount)}
              </span>
            </div>
          </div>
        </SectionCard>

        <div className="space-y-4">
          <SectionCard title="Informasi Pembayaran">
            <div className="space-y-3">
              <InfoRow icon={<CreditCard className="size-3.5" />} label="Metode">
                {PAYMENT_LABELS[sale.paymentMethod] ?? sale.paymentMethod}
              </InfoRow>
              <InfoRow
                icon={<CalendarClock className="size-3.5" />}
                label="Waktu"
              >
                {formatDateTime(sale.soldAt)}
              </InfoRow>
              <InfoRow icon={<UserRound className="size-3.5" />} label="Kasir">
                {sale.cashierName}
              </InfoRow>
              {sale.warehouse ? (
                <InfoRow icon={<Warehouse className="size-3.5" />} label="Gudang">
                  {sale.warehouse.code} — {sale.warehouse.name}
                </InfoRow>
              ) : null}
              <InfoRow icon={<ReceiptText className="size-3.5" />} label="Item">
                {formatNumber(sale.itemCount)} produk
              </InfoRow>
            </div>
          </SectionCard>

          {invoiceVersions.length > 0 ? (
            <SectionCard
              title="Dokumen Invoice"
              description="Setiap versi bersifat permanen dan tidak dapat diubah."
            >
              <ul className="divide-y divide-border/60">
                {invoiceVersions.map((ver, index) => {
                  const isLatest = index === 0;
                  const superseded =
                    !isLatest ||
                    (sale.status === "VOIDED" && ver.statusSnapshot !== "VOIDED");
                  const anchor = anchorByVersionId.get(ver.id) ?? null;
                  return (
                    <li key={ver.id} className="py-2.5 first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-[12px] font-medium">
                            Versi {ver.version}
                            {isLatest ? (
                              <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-primary">
                                Terbaru
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[9.5px] font-semibold text-muted-foreground">
                                <FileClock className="size-2.5" />
                                Riwayat
                              </span>
                            )}
                          </p>
                          <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                            {formatDateTime(ver.createdAt)} · Status saat
                            diterbitkan:{" "}
                            {ver.statusSnapshot === "VOIDED"
                              ? "DIBATALKAN"
                              : "LUNAS"}{" "}
                            · hash {ver.pdfSha256Prefix}…
                          </p>
                          {superseded && ver.statusSnapshot !== "VOIDED" ? (
                            <p className="mt-1 text-[10.5px] text-amber-700">
                              Status ini mencerminkan saat dokumen diterbitkan.
                              Versi pembatalan yang lebih baru telah
                              menggantikannya — versi ini hanya arsip historis.
                            </p>
                          ) : null}
                          <p className="mt-1 flex items-center gap-1 text-[10.5px] text-muted-foreground">
                            <Anchor className="size-3 shrink-0" />
                            {anchor ? (
                              <>
                                Terdaftar di NIAGARA Off-chain Registry ·{" "}
                                {anchor.provider} · hash{" "}
                                {anchor.payloadHash.slice(0, 12)}…
                                {anchor.anchoredAt
                                  ? ` · ${formatDateTime(anchor.anchoredAt)}`
                                  : ""}
                              </>
                            ) : (
                              "Belum terdaftar di registry off-chain."
                            )}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {!anchor ? (
                            <AnchorRegisterButton
                              saleId={sale.id}
                              version={ver.version}
                            />
                          ) : null}
                          <Button asChild variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px]">
                            <a href={`/sales/${sale.id}/invoice?v=${ver.version}`} download>
                              <Download className="size-3" />
                              PDF
                            </a>
                          </Button>
                          <Button asChild variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px]">
                            <Link href={`/sales/${sale.id}/invoice/verify?v=${ver.version}`}>
                              <ShieldCheck className="size-3" />
                              Verifikasi
                            </Link>
                          </Button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </SectionCard>
          ) : null}

          {canSeeCosts ? (
            <SectionCard
              title="Ringkasan Laba"
              description="Berdasarkan HPP yang tersimpan saat transaksi."
            >
              <div className="space-y-2">
                <SummaryRow label="Total Penjualan" value={formatIDR(sale.totalAmount)} />
                <SummaryRow label="HPP" value={formatIDR(sale.cogs)} />
                <div className="flex items-center justify-between border-t border-border/70 pt-2">
                  <span className="text-[12px] font-medium">Laba Kotor</span>
                  <span className="text-[14px] font-semibold text-emerald-600 tabular-nums">
                    {formatIDR(sale.grossProfit)}
                  </span>
                </div>
              </div>
            </SectionCard>
          ) : null}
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

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-[11.5px] text-muted-foreground">{label}</span>
      <span className="text-[12px] font-medium tabular-nums">{value}</span>
    </div>
  );
}
