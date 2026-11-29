import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BookOpenText } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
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
import {
  PaymentCancelButton,
  PaymentPostButton,
  PaymentVoidButton,
} from "@/components/supplier-payments/payment-actions";
import { PaymentStatusBadge } from "@/components/supplier-payments/payment-explorer";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import { getSupplierPaymentDetail } from "@/lib/queries/supplier-payments";
import { formatDate, formatDateTime, formatIDR } from "@/lib/format";
import { PAYMENT_LABELS } from "@/lib/constants";

export const metadata: Metadata = { title: "Detail Pembayaran Supplier" };

export const dynamic = "force-dynamic";

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <span className="text-[12px] text-muted-foreground">{label}</span>
      <span className="text-right text-[13px] font-medium">{value}</span>
    </div>
  );
}

export default async function SupplierPaymentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requirePagePermission("supplierPayments.view");
  const canManage = can(user.role, "supplierPayments.manage");

  const payment = await getSupplierPaymentDetail(user.companyId, id);
  if (!payment) notFound();

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Keuangan"
        title={payment.paymentNumber}
        description={`Pembayaran kepada ${payment.supplier.name}`}
        actions={
          <div className="flex items-center gap-2">
            <PaymentStatusBadge status={payment.status} />
            {canManage && payment.status === "DRAFT" ? (
              <>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/supplier-payments/${payment.id}/edit`}>
                    Ubah
                  </Link>
                </Button>
                <PaymentPostButton paymentId={payment.id} />
                <PaymentCancelButton paymentId={payment.id} />
              </>
            ) : null}
            {canManage && payment.status === "POSTED" ? (
              <PaymentVoidButton paymentId={payment.id} />
            ) : null}
          </div>
        }
      />

      <div className="space-y-4">
        <SectionCard title="Detail">
          <Row label="Tanggal" value={formatDate(payment.paymentDate)} />
          <Row
            label="Pemasok"
            value={
              payment.supplier.code
                ? `${payment.supplier.name} (${payment.supplier.code})`
                : payment.supplier.name
            }
          />
          <Row
            label="Jumlah"
            value={<span className="tabular-nums">{formatIDR(payment.amount)}</span>}
          />
          <Row
            label="Metode"
            value={PAYMENT_LABELS[payment.paymentMethod] ?? payment.paymentMethod}
          />
          <Row label="Referensi" value={payment.reference ?? "-"} />
          <Row label="Memo" value={payment.memo ?? "-"} />
          <Row
            label="Dibuat oleh"
            value={`${payment.createdByName} · ${formatDateTime(payment.createdAt)}`}
          />
          {payment.postedAt ? (
            <Row
              label="Diposting"
              value={`${payment.postedByName ?? "-"} · ${formatDateTime(payment.postedAt)}`}
            />
          ) : null}
          {payment.voidedAt ? (
            <>
              <Row
                label="Di-void oleh"
                value={`${payment.voidedByName ?? "-"} · ${formatDateTime(payment.voidedAt)}`}
              />
              <Row label="Alasan void" value={payment.voidReason ?? "-"} />
            </>
          ) : null}
        </SectionCard>

        <SectionCard
          title="Alokasi Penerimaan"
          description="Rincian pembayaran per penerimaan barang."
        >
          {payment.allocations.length === 0 ? (
            <p className="py-4 text-center text-[13px] text-muted-foreground">
              Belum ada alokasi.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Penerimaan</TableHead>
                    <TableHead>PO</TableHead>
                    <TableHead className="text-right">Jumlah</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payment.allocations.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-medium text-[12px]">
                        {row.receiptNumber}
                      </TableCell>
                      <TableCell className="text-[12px] text-muted-foreground">
                        {row.purchaseNumber}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {formatIDR(row.amount)}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell colSpan={2} className="text-right text-[12px] font-semibold">
                      Total
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatIDR(payment.amount)}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          )}
        </SectionCard>

        {payment.journal ? (
          <SectionCard
            title="Jurnal"
            description="Entri jurnal otomatis dari pembayaran ini."
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[13px]">
                <BookOpenText className="size-4 text-muted-foreground" />
                <span className="font-medium">{payment.journal.entryNumber}</span>
                <span className="text-muted-foreground">
                  {formatDate(payment.journal.entryDate)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {payment.journal.reversedByEntryNumber ? (
                  <Badge
                    variant="outline"
                    className="border-rose-500/25 bg-rose-500/10 text-rose-700"
                  >
                    Dibatalkan oleh {payment.journal.reversedByEntryNumber}
                  </Badge>
                ) : null}
                <Button asChild variant="outline" size="sm">
                  <Link href={`/journals/${payment.journal.id}`}>
                    Lihat Jurnal
                  </Link>
                </Button>
              </div>
            </div>
          </SectionCard>
        ) : null}

        <Button asChild variant="ghost" size="sm" className="gap-1.5">
          <Link href="/supplier-payments">
            <ArrowLeft className="size-3.5" />
            Kembali ke Pembayaran Supplier
          </Link>
        </Button>
      </div>
    </div>
  );
}
