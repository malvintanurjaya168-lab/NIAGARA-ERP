import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { BalanceForm } from "@/components/opening-balances/balance-form";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import {
  getOpeningBalanceAccountOptions,
  getOpeningBalanceDetail,
} from "@/lib/queries/opening-balances";
import { updateOpeningBalanceAction } from "@/lib/actions/opening-balances";

export const metadata: Metadata = { title: "Ubah Saldo Awal" };

export const dynamic = "force-dynamic";

export default async function EditOpeningBalancePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requirePagePermission("openingBalances.view");
  if (!can(user.role, "openingBalances.manage")) redirect("/unauthorized");

  const [accounts, balance] = await Promise.all([
    getOpeningBalanceAccountOptions(user.companyId),
    getOpeningBalanceDetail(user.companyId, id),
  ]);
  if (!balance) notFound();
  if (balance.status !== "DRAFT") redirect(`/accounting/opening-balances/${id}`);

  return (
    <div>
      <PageHeader
        eyebrow="Akuntansi"
        title={`Ubah ${balance.balanceNumber}`}
        description="Hanya saldo awal berstatus draft yang dapat diubah. Saldo awal yang sudah diposting tidak dapat diubah — gunakan void sebagai gantinya."
      />
      <BalanceForm
        accounts={accounts}
        action={updateOpeningBalanceAction}
        balanceId={balance.id}
        initial={{
          effectiveDate: balance.effectiveDate,
          memo: balance.memo,
          lines: balance.lines.map((line) => ({
            accountId: line.accountId,
            debit: line.debit,
            credit: line.credit,
          })),
        }}
        submitLabel="Simpan Perubahan"
      />
    </div>
  );
}
