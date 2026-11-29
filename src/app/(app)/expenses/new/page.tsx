import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { ExpenseForm } from "@/components/expenses/expense-form";
import { requirePagePermission } from "@/lib/auth-guards";
import { getExpenseAccountOptions } from "@/lib/queries/expenses";
import { getSupplierOptions } from "@/lib/queries/supplier-payments";
import { PPH23_OBJECTS, PPH23_OBJECT_LABELS } from "@/lib/tax/engine";

const PPH23_OBJECT_OPTIONS = PPH23_OBJECTS.map((value) => ({
  value,
  label: PPH23_OBJECT_LABELS[value],
}));

export const metadata: Metadata = { title: "Pengeluaran Baru" };

export const dynamic = "force-dynamic";

export default async function NewExpensePage() {
  const user = await requirePagePermission("expenses.manage");
  const [accounts, suppliers] = await Promise.all([
    getExpenseAccountOptions(user.companyId),
    getSupplierOptions(user.companyId),
  ]);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Keuangan"
        title="Pengeluaran Baru"
        description="Buat catatan pengeluaran baru sebagai draft."
      />
      <ExpenseForm
        accounts={accounts}
        suppliers={suppliers}
        pph23Objects={PPH23_OBJECT_OPTIONS}
      />
    </div>
  );
}
