import type { Metadata } from "next";
import { CircleCheck, FileEdit, Landmark } from "lucide-react";
import { MetricCard } from "@/components/shared/metric-card";
import { PageHeader } from "@/components/shared/page-header";
import { BalanceExplorer } from "@/components/opening-balances/balance-explorer";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import { getOpeningBalanceList } from "@/lib/queries/opening-balances";

export const metadata: Metadata = { title: "Saldo Awal" };

export const dynamic = "force-dynamic";

export default async function OpeningBalancesPage() {
  const user = await requirePagePermission("openingBalances.view");
  const canManage = can(user.role, "openingBalances.manage");
  const balances = await getOpeningBalanceList(user.companyId);

  const posted = balances.find((row) => row.status === "POSTED");
  const draftCount = balances.filter((row) => row.status === "DRAFT").length;

  return (
    <div>
      <PageHeader
        eyebrow="Akuntansi"
        title="Saldo Awal"
        description="Masukkan saldo akun terverifikasi pada tanggal cutover akuntansi. Saldo awal menjadi jurnal pembuka dan tidak dapat diubah setelah diposting."
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <MetricCard
          label="Saldo Awal Tercatat"
          value={posted ? 1 : 0}
          icon={<CircleCheck className="size-4" />}
          hint={
            posted
              ? `${posted.balanceNumber} efektif ${posted.effectiveDate}`
              : "Belum ada saldo awal tercatat"
          }
          tone={posted ? "positive" : "default"}
        />
        <MetricCard
          label="Total Debit (Aktif)"
          value={posted?.totalDebit ?? 0}
          variant="idr-compact"
          icon={<Landmark className="size-4" />}
          hint="Saldo awal yang diposting"
        />
        <MetricCard
          label="Draft"
          value={draftCount}
          icon={<FileEdit className="size-4" />}
          hint="Menunggu posting"
          tone={draftCount > 0 ? "warning" : "default"}
        />
      </div>

      <BalanceExplorer balances={balances} canManage={canManage} />
    </div>
  );
}
