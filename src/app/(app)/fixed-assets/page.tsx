import type { Metadata } from "next";
import { MetricCard } from "@/components/shared/metric-card";
import { PageHeader } from "@/components/shared/page-header";
import { FixedAssetsExplorer } from "@/components/fixed-assets/fixed-assets-explorer";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import {
  getFixedAssetList,
  getFixedAssetStats,
} from "@/lib/queries/fixed-assets";
import { Building2, CircleCheck, Landmark, TrendingDown } from "lucide-react";

export const metadata: Metadata = { title: "Aset Tetap" };

export const dynamic = "force-dynamic";

export default async function FixedAssetsPage() {
  const user = await requirePagePermission("fixedassets.view");
  const canManage = can(user.role, "fixedassets.manage");

  const [stats, assets] = await Promise.all([
    getFixedAssetStats(user.companyId),
    getFixedAssetList(user.companyId),
  ]);

  return (
    <div>
      <PageHeader
        eyebrow="Keuangan"
        title="Aset Tetap"
        description="Register aset tetap perusahaan dan penyusutan garis lurus bulanan dengan jurnal otomatis."
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Total Aset"
          value={stats.total}
          icon={<Building2 className="size-4" />}
          hint={`${stats.active} aktif · ${stats.fullyDepreciated} lunas susut · ${stats.disposed} dilepas`}
        />
        <MetricCard
          label="Nilai Perolehan"
          value={stats.cost} variant="idr"
          icon={<Landmark className="size-4" />}
          hint="Total harga perolehan tercatat"
        />
        <MetricCard
          label="Akumulasi Penyusutan"
          value={stats.accumulated} variant="idr"
          icon={<TrendingDown className="size-4" />}
          hint={`${stats.periods} periode penyusutan`}
          tone="warning"
        />
        <MetricCard
          label="Nilai Buku Bersih"
          value={stats.cost - stats.accumulated} variant="idr"
          icon={<CircleCheck className="size-4" />}
          hint="Harga perolehan dikurangi akumulasi"
          tone="positive"
        />
      </div>

      <FixedAssetsExplorer assets={assets} canManage={canManage} />
    </div>
  );
}
