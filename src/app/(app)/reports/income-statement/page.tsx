import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { IncomeStatementFilters } from "./income-statement-filters";
import { IncomeStatementView } from "@/components/reports/statement-view";
import { requirePagePermission } from "@/lib/auth-guards";
import { getIncomeStatement } from "@/lib/queries/financial-statements";
import { formatDate, formatIDR } from "@/lib/format";

export const metadata: Metadata = { title: "Laporan Laba Rugi" };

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

function fiscalYearStart(asOf: Date, startMonth: number): Date {
  const m = asOf.getUTCMonth() + 1;
  const fyYear = m >= startMonth ? asOf.getUTCFullYear() : asOf.getUTCFullYear() - 1;
  return new Date(Date.UTC(fyYear, startMonth - 1, 1));
}

export default async function IncomeStatementPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requirePagePermission("reports.accounting.view");
  const params = await searchParams;

  const now = new Date();
  const fyStart = fiscalYearStart(now, user.company.fiscalYearStartMonth);
  const from = parseDay(single(params.from)) ?? fyStart;
  const to = parseDay(single(params.to)) ?? now;

  const report = await getIncomeStatement(user.companyId, from, to);

  // Comparable prior-year period (same length, one year earlier).
  const priorFrom = new Date(Date.UTC(from.getUTCFullYear() - 1, from.getUTCMonth(), from.getUTCDate()));
  const priorTo = new Date(Date.UTC(to.getUTCFullYear() - 1, to.getUTCMonth(), to.getUTCDate()));
  const priorUnavailable =
    !report.earliestJournalDate || report.earliestJournalDate > priorTo.toISOString().slice(0, 10);
  const prior = priorUnavailable
    ? null
    : await getIncomeStatement(user.companyId, priorFrom, priorTo);

  const periodLabel = `${formatDate(report.from)} – ${formatDate(report.to)}`;

  return (
    <div>
      <PageHeader
        eyebrow="Laporan Keuangan"
        title="Laporan Laba Rugi"
        description="Pendapatan dan beban periode berjalan berdasarkan jurnal yang sudah diposting, termasuk jurnal pembalik."
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Periode laporan
          </p>
          <p className="text-[13px] font-medium">{periodLabel}</p>
        </div>
        <Suspense>
          <IncomeStatementFilters from={report.from} to={report.to} />
        </Suspense>
      </div>

      {report.unmappedPL.length > 0 ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <div className="text-[12px] text-amber-800">
            <p className="font-semibold">
              {report.unmappedPL.length} akun pendapatan/beban belum dipetakan
              sehingga tidak muncul di laporan ini:
            </p>
            <ul className="mt-1 list-inside list-disc">
              {report.unmappedPL.slice(0, 8).map((a) => (
                <li key={a.accountId}>
                  {a.code} — {a.name} ({formatIDR(a.balance)})
                </li>
              ))}
            </ul>
            <p className="mt-1">
              Petakan akun di{" "}
              <Link
                href="/settings/financial-report-mapping"
                className="font-semibold underline"
              >
                Pemetaan Laporan
              </Link>
              .
            </p>
          </div>
        </div>
      ) : null}

      {!report.hasActivity ? (
        <SectionCard title="Laporan Laba Rugi">
          <EmptyState
            title="Belum ada aktivitas jurnal pada periode ini"
            description="Laporan laba rugi akan terisi setelah ada jurnal yang diposting dalam rentang tanggal yang dipilih."
            className="border-0 bg-transparent py-12"
          />
        </SectionCard>
      ) : (
        <SectionCard
          title={periodLabel}
          description="Jurnal pembalik transaksi batal dihitung dalam periode yang sesuai — tidak ada penyesuaian tambahan."
        >
          <IncomeStatementView
            sections={report.sections}
            totalRevenue={report.totalRevenue}
            totalExpense={report.totalExpense}
            netIncome={report.netIncome}
          />

          {prior ? (
            <div className="mt-4 grid gap-2 border-t border-border/70 pt-3 text-[12px] sm:grid-cols-3">
              {[
                ["Pendapatan", prior.totalRevenue],
                ["Beban", prior.totalExpense],
                ["Laba/Rugi Bersih", prior.netIncome],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border border-border/70 px-3 py-2">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    {label} — {formatDate(prior.from)} s.d. {formatDate(prior.to)}
                  </p>
                  <p className="font-semibold tabular-nums">{formatIDR(value as number)}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 border-t border-border/70 pt-3 text-[11px] text-muted-foreground">
              Perbandingan periode sebelumnya tidak tersedia — jurnal paling awal
              dicatat {report.earliestJournalDate
                ? formatDate(report.earliestJournalDate)
                : "belum ada"}
              , setelah akhir periode pembanding. Angka periode lalu tidak dikarang.
            </p>
          )}
        </SectionCard>
      )}
    </div>
  );
}
