import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { BalanceForm } from "@/components/opening-balances/balance-form";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import { getOpeningBalanceAccountOptions } from "@/lib/queries/opening-balances";
import { createOpeningBalanceAction } from "@/lib/actions/opening-balances";

export const metadata: Metadata = { title: "Saldo Awal Baru" };

export const dynamic = "force-dynamic";

export default async function NewOpeningBalancePage() {
  const user = await requirePagePermission("openingBalances.view");
  if (!can(user.role, "openingBalances.manage")) redirect("/unauthorized");

  const accounts = await getOpeningBalanceAccountOptions(user.companyId);

  return (
    <div>
      <PageHeader
        eyebrow="Akuntansi"
        title="Saldo Awal Baru"
        description="Masukkan saldo debit/kredit per akun. Pastikan total debit sama dengan total kredit — akun penyeimbang harus Anda tentukan sendiri. Tanggal efektif adalah tanggal cutover: seluruh transaksi operasional harus bertanggal setelah tanggal ini."
      />
      <BalanceForm
        accounts={accounts}
        action={createOpeningBalanceAction}
        submitLabel="Simpan Draft"
      />
    </div>
  );
}
