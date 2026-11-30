import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { ExpenseForm } from "@/components/expenses/expense-form";
import { requirePagePermission } from "@/lib/auth-guards";
import { getExpenseAccountOptions, getExpenseDetail } from "@/lib/queries/expenses";
import { getSupplierOptions } from "@/lib/queries/supplier-payments";
import { PPH23_OBJECTS, PPH23_OBJECT_LABELS } from "@/lib/tax/engine";

const PPH23_OBJECT_OPTIONS = PPH23_OBJECTS.map((value) => ({
  value,
  label: PPH23_OBJECT_LABELS[value],
}));

export const metadata: Metadata = { title: "Ubah Pengeluaran" };

export const dynamic = "force-dynamic";

export default async function EditExpensePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requirePagePermission("expenses.manage");

  const [expense, accounts, suppliers] = await Promise.all([
    getExpenseDetail(user.companyId, id),
    getExpenseAccountOptions(user.companyId),
    getSupplierOptions(user.companyId),
  ]);
  if (!expense || expense.status !== "DRAFT") notFound();

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Keuangan"
        title={`Ubah ${expense.expenseNumber}`}
        description="Perbarui draft pengeluaran sebelum diposting."
      />
      <ExpenseForm
        accounts={accounts}
        suppliers={suppliers}
        pph23Objects={PPH23_OBJECT_OPTIONS}
        initial={{
          expenseId: expense.id,
          expenseAccountId: expense.account.id,
          expenseDate: expense.expenseDate,
          amount: expense.amount,
          description: expense.description,
          reference: expense.reference ?? "",
          memo: expense.memo ?? "",
          paymentMethod: expense.paymentMethod,
          partnerId: expense.partnerId,
          pph23ObjectKey: expense.pph23ObjectKey,
        }}
      />
    </div>
  );
}
