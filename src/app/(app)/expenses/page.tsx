import type { Metadata } from "next";
import { MetricCard } from "@/components/shared/metric-card";
import { PageHeader } from "@/components/shared/page-header";
import { ExpenseExplorer } from "@/components/expenses/expense-explorer";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import {
  getExpenseAccountOptions,
  getExpenseList,
  getExpenseStats,
} from "@/lib/queries/expenses";
import { formatIDR } from "@/lib/format";
import { ReceiptText, Wallet, FileEdit, CircleCheck } from "lucide-react";

export const metadata: Metadata = { title: "Pengeluaran" };

export const dynamic = "force-dynamic";

export default async function ExpensesPage() {
  const user = await requirePagePermission("expenses.view");
  const canManage = can(user.role, "expenses.manage");

  const [stats, list, accounts] = await Promise.all([
    getExpenseStats(user.companyId),
    getExpenseList({ companyId: user.companyId, pageSize: 500 }),
    getExpenseAccountOptions(user.companyId),
  ]);

  return (
    <div>
      <PageHeader
        eyebrow="Keuangan"
        title="Pengeluaran"
        description="Catat dan kelola biaya operasional perusahaan dengan jurnal otomatis."
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Total Pengeluaran"
          value={stats.total}
          icon={<ReceiptText className="size-4" />}
          hint="Seluruh catatan pengeluaran"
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
          label="Akun Beban"
          value={accounts.length}
          icon={<Wallet className="size-4" />}
          hint="Akun EXPENSE aktif"
        />
      </div>

      <ExpenseExplorer
        expenses={list.items}
        accounts={accounts}
        canManage={canManage}
      />
    </div>
  );
}
