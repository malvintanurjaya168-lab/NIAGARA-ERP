import type { Metadata } from "next";
import {
  CircleCheck,
  CircleDashed,
  PackageCheck,
  ShoppingCart,
} from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { MetricCard } from "@/components/shared/metric-card";
import { PurchaseExplorer } from "@/components/purchases/purchase-explorer";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import {
  getPurchaseList,
  getPurchaseStats,
  getPurchaseSupplierOptions,
} from "@/lib/queries/purchases";

export const metadata: Metadata = { title: "Pembelian" };

export const dynamic = "force-dynamic";

export default async function PurchasesPage() {
  const user = await requirePagePermission("purchases.view");
  const canManage = can(user.role, "purchases.manage");

  const [stats, list, suppliers] = await Promise.all([
    getPurchaseStats(user.companyId),
    getPurchaseList({ companyId: user.companyId, pageSize: 100 }),
    getPurchaseSupplierOptions(user.companyId),
  ]);

  const inProgress = stats.ordered + stats.partiallyReceived;

  return (
    <div>
      <PageHeader
        eyebrow="Operasional"
        title="Pembelian"
        description="Kelola pesanan pembelian dari pemasok dan penerimaan barang ke gudang."
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Total Pembelian"
          value={stats.total}
          icon={<ShoppingCart className="size-4" />}
          hint="Seluruh riwayat pembelian"
        />
        <MetricCard
          label="Draft"
          value={stats.draft}
          icon={<CircleDashed className="size-4" />}
          hint="Belum dikirim ke pemasok"
          tone={stats.draft > 0 ? "warning" : "default"}
        />
        <MetricCard
          label="Dalam Proses"
          value={inProgress}
          icon={<PackageCheck className="size-4" />}
          hint="Dipesan / diterima sebagian"
          tone={inProgress > 0 ? "warning" : "default"}
        />
        <MetricCard
          label="Selesai / Batal"
          value={stats.received + stats.cancelled}
          icon={<CircleCheck className="size-4" />}
          hint={`${stats.received} diterima · ${stats.cancelled} dibatalkan`}
        />
      </div>

      <PurchaseExplorer
        purchases={list.items}
        suppliers={suppliers}
        canManage={canManage}
      />
    </div>
  );
}
