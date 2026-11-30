import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BookOpenText } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ExpenseCancelButton,
  ExpensePostButton,
  ExpenseVoidButton,
} from "@/components/expenses/expense-actions";
import { ExpenseStatusBadge } from "@/components/expenses/expense-explorer";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import { getExpenseDetail } from "@/lib/queries/expenses";
import { formatDate, formatDateTime, formatIDR } from "@/lib/format";
import { PAYMENT_LABELS } from "@/lib/constants";

export const metadata: Metadata = { title: "Detail Pengeluaran" };

export const dynamic = "force-dynamic";

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <span className="text-[12px] text-muted-foreground">{label}</span>
      <span className="text-right text-[13px] font-medium">{value}</span>
    </div>
  );
}

export default async function ExpenseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requirePagePermission("expenses.view");
  const canManage = can(user.role, "expenses.manage");

  const expense = await getExpenseDetail(user.companyId, id);
  if (!expense) notFound();

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Keuangan"
        title={expense.expenseNumber}
        description={expense.description}
        actions={
          <div className="flex items-center gap-2">
            <ExpenseStatusBadge status={expense.status} />
            {canManage && expense.status === "DRAFT" ? (
              <>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/expenses/${expense.id}/edit`}>Ubah</Link>
                </Button>
                <ExpensePostButton expenseId={expense.id} />
                <ExpenseCancelButton expenseId={expense.id} />
              </>
            ) : null}
            {canManage && expense.status === "POSTED" ? (
              <ExpenseVoidButton expenseId={expense.id} />
            ) : null}
          </div>
        }
      />

      <div className="space-y-4">
        <SectionCard title="Detail">
          <Row label="Tanggal" value={formatDate(expense.expenseDate)} />
          <Row label="Akun Beban" value={`${expense.account.code} — ${expense.account.name}`} />
          <Row label="Jumlah" value={<span className="tabular-nums">{formatIDR(expense.amount)}</span>} />
          <Row label="Metode" value={PAYMENT_LABELS[expense.paymentMethod] ?? expense.paymentMethod} />
          <Row label="Referensi" value={expense.reference ?? "-"} />
          <Row label="Memo" value={expense.memo ?? "-"} />
          <Row label="Dibuat oleh" value={`${expense.createdByName} · ${formatDateTime(expense.createdAt)}`} />
          {expense.postedAt ? (
            <Row label="Diposting" value={`${expense.postedByName ?? "-"} · ${formatDateTime(expense.postedAt)}`} />
          ) : null}
          {expense.voidedAt ? (
            <>
              <Row label="Di-void oleh" value={`${expense.voidedByName ?? "-"} · ${formatDateTime(expense.voidedAt)}`} />
              <Row label="Alasan void" value={expense.voidReason ?? "-"} />
            </>
          ) : null}
        </SectionCard>

        {expense.journal ? (
          <SectionCard
            title="Jurnal"
            description="Entri jurnal otomatis dari pengeluaran ini."
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[13px]">
                <BookOpenText className="size-4 text-muted-foreground" />
                <span className="font-medium">{expense.journal.entryNumber}</span>
                <span className="text-muted-foreground">
                  {formatDate(expense.journal.entryDate)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {expense.journal.reversedByEntryNumber ? (
                  <Badge variant="outline" className="border-rose-500/25 bg-rose-500/10 text-rose-700">
                    Dibatalkan oleh {expense.journal.reversedByEntryNumber}
                  </Badge>
                ) : null}
                <Button asChild variant="outline" size="sm">
                  <Link href={`/journals/${expense.journal.id}`}>Lihat Jurnal</Link>
                </Button>
              </div>
            </div>
          </SectionCard>
        ) : null}

        <Button asChild variant="ghost" size="sm" className="gap-1.5">
          <Link href="/expenses">
            <ArrowLeft className="size-3.5" />
            Kembali ke Pengeluaran
          </Link>
        </Button>
      </div>
    </div>
  );
}
