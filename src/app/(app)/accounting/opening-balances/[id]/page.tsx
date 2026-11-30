import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Pencil } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  BalancePostButton,
  BalanceVoidButton,
  BalanceCancelButton,
} from "@/components/opening-balances/balance-actions";
import { BalanceStatusBadge } from "@/components/opening-balances/balance-explorer";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import { getOpeningBalanceDetail } from "@/lib/queries/opening-balances";
import { ACCOUNT_TYPE_BADGE, ACCOUNT_TYPE_LABELS } from "@/lib/constants";
import { formatDate, formatIDR } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Detail Saldo Awal" };

export const dynamic = "force-dynamic";

export default async function OpeningBalanceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requirePagePermission("openingBalances.view");
  const canManage = can(user.role, "openingBalances.manage");

  const balance = await getOpeningBalanceDetail(user.companyId, id);
  if (!balance) notFound();

  const totalDebit = balance.lines.reduce((s, l) => s + l.debit, 0);
  const totalCredit = balance.lines.reduce((s, l) => s + l.credit, 0);

  return (
    <div>
      <PageHeader
        eyebrow="Akuntansi"
        title={balance.balanceNumber}
        description={`Tanggal efektif ${formatDate(balance.effectiveDate)}. Dibuat oleh ${balance.createdByName}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <BalanceStatusBadge status={balance.status} />
            {canManage && balance.status === "DRAFT" ? (
              <>
                <Button asChild size="sm" variant="outline" className="gap-1.5">
                  <Link href={`/accounting/opening-balances/${balance.id}/edit`}>
                    <Pencil className="size-3.5" />
                    Ubah Draft
                  </Link>
                </Button>
                <BalancePostButton balanceId={balance.id} />
                <BalanceCancelButton balanceId={balance.id} />
              </>
            ) : null}
            {canManage && balance.status === "POSTED" ? (
              <BalanceVoidButton balanceId={balance.id} />
            ) : null}
          </div>
        }
      />

      <div className="mb-4">
        <Button asChild variant="ghost" size="sm" className="gap-1.5 text-muted-foreground">
          <Link href="/accounting/opening-balances">
            <ArrowLeft className="size-3.5" />
            Kembali ke Saldo Awal
          </Link>
        </Button>
      </div>

      {balance.memo ? (
        <p className="mb-4 rounded-xl border border-border/70 bg-muted/30 px-4 py-3 text-[12px] text-muted-foreground">
          {balance.memo}
        </p>
      ) : null}

      {balance.status === "VOIDED" && balance.voidReason ? (
        <div className="mb-4 rounded-xl border border-rose-500/25 bg-rose-500/5 px-4 py-3">
          <p className="text-[12px] text-muted-foreground">
            <span className="font-medium text-rose-700">Void:</span>{" "}
            {balance.voidReason}
            {balance.voidedByName ? ` — oleh ${balance.voidedByName}` : ""}
            {balance.voidedAt ? ` pada ${formatDate(balance.voidedAt.slice(0, 10))}` : ""}
          </p>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-3">
        <SectionCard
          title="Baris Akun"
          description={`${balance.lines.length} akun · Total debit ${formatIDR(totalDebit)} = kredit ${formatIDR(totalCredit)}.`}
          className="xl:col-span-2"
        >
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kode</TableHead>
                  <TableHead>Akun</TableHead>
                  <TableHead>Tipe</TableHead>
                  <TableHead className="text-right">Debit</TableHead>
                  <TableHead className="text-right">Kredit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {balance.lines.map((line) => (
                  <TableRow key={line.id}>
                    <TableCell className="font-mono text-[11px] text-muted-foreground">
                      {line.accountCode}
                    </TableCell>
                    <TableCell className="text-[12px] font-medium">
                      {line.accountName}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={cn(
                          "border px-1.5 py-0 text-[9.5px] font-medium",
                          ACCOUNT_TYPE_BADGE[line.accountType as keyof typeof ACCOUNT_TYPE_BADGE] ??
                            "border-border",
                        )}
                      >
                        {ACCOUNT_TYPE_LABELS[line.accountType as keyof typeof ACCOUNT_TYPE_LABELS] ??
                          line.accountType}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {line.debit > 0 ? formatIDR(line.debit) : "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {line.credit > 0 ? formatIDR(line.credit) : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <tfoot>
                <TableRow>
                  <TableCell colSpan={3} className="text-[12px] font-semibold">
                    Total
                  </TableCell>
                  <TableCell className="text-right text-[12px] font-semibold tabular-nums">
                    {formatIDR(totalDebit)}
                  </TableCell>
                  <TableCell className="text-right text-[12px] font-semibold tabular-nums">
                    {formatIDR(totalCredit)}
                  </TableCell>
                </TableRow>
              </tfoot>
            </Table>
          </div>
        </SectionCard>

        <div className="space-y-4">
          <SectionCard title="Jurnal">
            {balance.journal ? (
              <div className="space-y-2 text-[12px]">
                <p>
                  <Link
                    href={`/journals/${balance.journal.id}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {balance.journal.entryNumber}
                  </Link>
                </p>
                <p className="text-muted-foreground">
                  Tanggal {formatDate(balance.journal.entryDate)}
                </p>
                {balance.journal.reversedByEntryNumber ? (
                  <p className="text-muted-foreground">
                    Dibatalkan oleh jurnal {balance.journal.reversedByEntryNumber}
                  </p>
                ) : null}
              </div>
            ) : (
              <EmptyState
                title="Belum ada jurnal"
                description="Jurnal dibuat saat saldo awal diposting."
                className="border-0 bg-transparent py-8"
              />
            )}
          </SectionCard>

          <SectionCard title="Riwayat">
            <dl className="space-y-2 text-[12px]">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Dibuat</dt>
                <dd className="font-medium">{balance.createdByName}</dd>
              </div>
              {balance.postedAt ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Diposting</dt>
                  <dd className="font-medium">
                    {balance.postedByName ?? "—"}
                  </dd>
                </div>
              ) : null}
              {balance.voidedAt ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Di-void</dt>
                  <dd className="font-medium">
                    {balance.voidedByName ?? "—"}
                  </dd>
                </div>
              ) : null}
            </dl>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
