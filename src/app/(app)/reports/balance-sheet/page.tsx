import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { BalanceSheetFilters } from "./balance-sheet-filters";
import { BalanceSheetView } from "@/components/reports/statement-view";
import { requirePagePermission } from "@/lib/auth-guards";
import { getBalanceSheet } from "@/lib/queries/financial-statements";
import { ACCOUNT_TYPE_LABELS } from "@/lib/constants";
import { formatDate, formatIDR } from "@/lib/format";

export const metadata: Metadata = { title: "Laporan Posisi Keuangan" };

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function single(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function parseDay(key: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return undefined;
  const date = new Date(`${key}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export default async function BalanceSheetPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requirePagePermission("reports.accounting.view");
  const params = await searchParams;

  const asOf = parseDay(single(params.date)) ?? new Date();
  const report = await getBalanceSheet(user.companyId, asOf, {
    fiscalYearStartMonth: user.company.fiscalYearStartMonth,
  });

  const completeness = report.completeness;
  const hasActivity =
    report.totalAssets !== 0 ||
    report.totalLiabilitiesAndEquity !== 0 ||
    completeness.mappedAccounts > 0;

  return (
    <div className="print:bg-white">
      <PageHeader
        eyebrow="Laporan Keuangan"
        title="Laporan Posisi Keuangan"
        description="Posisi aset, liabilitas, dan ekuitas per tanggal laporan, diturunkan dari jurnal yang sudah diposting."
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Per tanggal
          </p>
          <p className="text-[13px] font-medium">{formatDate(report.asOf)}</p>
        </div>
        <Suspense>
          <BalanceSheetFilters date={report.asOf} />
        </Suspense>
      </div>

      {report.imbalanced ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/5 px-4 py-3">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" />
          <p className="text-[12px] text-rose-700">
            <span className="font-semibold">Laporan tidak balance.</span> Total
            Aset {formatIDR(report.totalAssets)} ≠ Total Liabilitas + Ekuitas{" "}
            {formatIDR(report.totalLiabilitiesAndEquity)} (selisih{" "}
            {formatIDR(report.difference)}). Kemungkinan ada akun bersaldo
            yang belum dipetakan ke pos laporan — periksa kelengkapan
            pemetaan di{" "}
            <Link
              href="/settings/financial-report-mapping"
              className="font-semibold underline"
            >
              Pemetaan Laporan
            </Link>
            .
          </p>
        </div>
      ) : null}

      {completeness.unmappedWithBalance.length > 0 ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <div className="text-[12px] text-amber-800">
            <p className="font-semibold">
              {completeness.unmappedWithBalance.length} akun aktif belum dipetakan
              dan memiliki saldo:
            </p>
            <ul className="mt-1 list-inside list-disc">
              {completeness.unmappedWithBalance.slice(0, 8).map((a) => (
                <li key={a.accountId}>
                  {a.code} — {a.name} (
                  {ACCOUNT_TYPE_LABELS[a.type as keyof typeof ACCOUNT_TYPE_LABELS] ?? a.type},{" "}
                  {formatIDR(a.balance)})
                </li>
              ))}
            </ul>
            {completeness.unmappedWithBalance.length > 8 ? (
              <p className="mt-1">…dan {completeness.unmappedWithBalance.length - 8} lainnya.</p>
            ) : null}
          </div>
        </div>
      ) : null}

      {report.priorUnavailable ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-border bg-muted/40 px-4 py-3">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p className="text-[12px] text-muted-foreground">
            Perbandingan periode sebelumnya tidak tersedia — jurnal paling awal
            dicatat {report.earliestJournalDate
              ? formatDate(report.earliestJournalDate)
              : "belum ada"}
            , setelah tanggal pembanding. Angka periode lalu tidak dikarang;
            lengkapi dengan saldo awal pada tanggal cutover.
          </p>
        </div>
      ) : null}

      {completeness.mappedInactive.length > 0 ? (
        <p className="mb-3 text-[11px] text-muted-foreground">
          {completeness.mappedInactive.length} akun nonaktif masih terpetakan
          (dipertahankan untuk saldo historis).
        </p>
      ) : null}

      {!hasActivity ? (
        <SectionCard title="Laporan Posisi Keuangan">
          <EmptyState
            title="Belum ada data jurnal"
            description="Laporan posisi keuangan akan terisi setelah ada jurnal yang diposting. Lengkapi pemetaan akun terlebih dahulu di Pengaturan."
            className="border-0 bg-transparent py-12"
          />
        </SectionCard>
      ) : (
        <SectionCard
          title={`Per ${formatDate(report.asOf)}`}
          description={
            report.priorAsOf
              ? `Perbandingan: per ${formatDate(report.priorAsOf)}.`
              : "Tanpa kolom perbandingan — data periode sebelumnya tidak tersedia."
          }
        >
          <BalanceSheetView sections={report.sections} />

          {report.prior ? (
            <div className="mt-4 grid gap-2 border-t border-border/70 pt-3 text-[12px] sm:grid-cols-2">
              <div className="rounded-lg border border-border/70 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  Total Aset — {formatDate(report.priorAsOf!)}
                </p>
                <p className="font-semibold tabular-nums">{formatIDR(report.prior.totalAssets)}</p>
              </div>
              <div className="rounded-lg border border-border/70 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  Total Liabilitas + Ekuitas — {formatDate(report.priorAsOf!)}
                </p>
                <p className="font-semibold tabular-nums">
                  {formatIDR(report.prior.totalLiabilitiesAndEquity)}
                </p>
              </div>
            </div>
          ) : null}

          <div className="mt-4 grid gap-2 border-t border-border/70 pt-3 text-[12px] sm:grid-cols-2">
            <div className="flex justify-between rounded-lg border border-border/70 px-3 py-2">
              <span className="text-muted-foreground">Total Aset</span>
              <span className="font-semibold tabular-nums">{formatIDR(report.totalAssets)}</span>
            </div>
            <div className="flex justify-between rounded-lg border border-border/70 px-3 py-2">
              <span className="text-muted-foreground">Total Liabilitas + Ekuitas</span>
              <span className="font-semibold tabular-nums">{formatIDR(report.totalLiabilitiesAndEquity)}</span>
            </div>
            <div className="flex justify-between rounded-lg border border-border/70 px-3 py-2 sm:col-span-2">
              <span className="text-muted-foreground">
                Laba tahun berjalan (FY sejak {formatDate(report.fiscalYearStart)})
              </span>
              <span className="font-semibold tabular-nums">{formatIDR(report.currentYearEarnings)}</span>
            </div>
          </div>
        </SectionCard>
      )}

      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <ArrowRight className="size-3" />
        Lihat juga{" "}
        <Link href="/reports/income-statement" className="font-medium text-primary hover:underline">
          Laporan Laba Rugi
        </Link>{" "}
        dan{" "}
        <Link href="/reports/financial-notes" className="font-medium text-primary hover:underline">
          Catatan atas Laporan Keuangan
        </Link>
        .
      </p>
    </div>
  );
}
