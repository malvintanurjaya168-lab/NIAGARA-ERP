import type { Metadata } from "next";
import { MetricCard } from "@/components/shared/metric-card";
import { PageHeader } from "@/components/shared/page-header";
import { PaymentExplorer } from "@/components/supplier-payments/payment-explorer";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import {
  getSupplierOptions,
  getSupplierPaymentList,
  getSupplierPaymentStats,
} from "@/lib/queries/supplier-payments";
import { formatIDR } from "@/lib/format";
import { Banknote, CircleCheck, FileEdit, Scale } from "lucide-react";

export const metadata: Metadata = { title: "Pembayaran Supplier" };

export const dynamic = "force-dynamic";

export default async function SupplierPaymentsPage() {
  const user = await requirePagePermission("supplierPayments.view");
  const canManage = can(user.role, "supplierPayments.manage");

  const [stats, list, suppliers] = await Promise.all([
    getSupplierPaymentStats(user.companyId),
    getSupplierPaymentList({ companyId: user.companyId, pageSize: 500 }),
    getSupplierOptions(user.companyId),
  ]);

  return (
    <div>
      <PageHeader
        eyebrow="Keuangan"
        title="Pembayaran Supplier"
        description="Lunasi tagihan pembelian dari penerimaan yang sudah tercatat."
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Total Pembayaran"
          value={stats.total}
          icon={<Banknote className="size-4" />}
          hint="Seluruh catatan pembayaran"
        />
        <MetricCard
          label="Tercatat"
          value={stats.postedCount}
          icon={<CircleCheck className="size-4" />}
          hint={formatIDR(stats.postedAmount)}
          tone="positive"
        />
        <MetricCard
          label="Draft"
          value={stats.draftCount}
          icon={<FileEdit className="size-4" />}
          hint="Menunggu posting"
          tone={stats.draftCount > 0 ? "warning" : "default"}
        />
        <MetricCard
          label="Sisa Tagihan"
          value={stats.outstandingTotal}
          icon={<Scale className="size-4" />}
          hint="Total outstanding penerimaan (IDR)"
          tone={stats.outstandingTotal > 0 ? "warning" : "default"}
        />
      </div>

      <PaymentExplorer
        payments={list.items}
        suppliers={suppliers}
        canManage={canManage}
      />
    </div>
  );
}
