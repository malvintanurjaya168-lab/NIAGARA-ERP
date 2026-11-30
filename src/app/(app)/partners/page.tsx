import type { Metadata } from "next";
import { CircleX, Handshake, Store, Users } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { MetricCard } from "@/components/shared/metric-card";
import { PartnerExplorer } from "@/components/partners/partner-explorer";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import {
  getPartnerList,
  getPartnerStats,
} from "@/lib/queries/partners";

export const metadata: Metadata = { title: "Mitra Usaha" };

export const dynamic = "force-dynamic";

export default async function PartnersPage() {
  const user = await requirePagePermission("partners.view");
  const canManage = can(user.role, "partners.manage");

  const [stats, list] = await Promise.all([
    getPartnerStats(user.companyId),
    getPartnerList({ companyId: user.companyId, pageSize: 200 }),
  ]);

  return (
    <div>
      <PageHeader
        eyebrow="Operasional"
        title="Mitra Usaha"
        description="Kelola data pelanggan dan pemasok perusahaan Anda."
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Total Mitra"
          value={stats.total}
          icon={<Handshake className="size-4" />}
          hint="Seluruh mitra terdaftar"
        />
        <MetricCard
          label="Pelanggan"
          value={stats.customers}
          icon={<Users className="size-4" />}
          hint="Termasuk mitra ganda"
          tone="positive"
        />
        <MetricCard
          label="Pemasok"
          value={stats.suppliers}
          icon={<Store className="size-4" />}
          hint="Termasuk mitra ganda"
        />
        <MetricCard
          label="Nonaktif"
          value={stats.inactive}
          icon={<CircleX className="size-4" />}
          hint="Tidak dipakai transaksi baru"
          tone={stats.inactive > 0 ? "warning" : "default"}
        />
      </div>

      <PartnerExplorer partners={list.items} canManage={canManage} />
    </div>
  );
}
