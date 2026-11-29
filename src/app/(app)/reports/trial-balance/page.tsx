import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { TrialBalanceFilters } from "./trial-balance-filters";
import { requirePagePermission } from "@/lib/auth-guards";
import { getTrialBalance } from "@/lib/queries/accounting-reports";
import { ACCOUNT_TYPE_BADGE, ACCOUNT_TYPE_LABELS } from "@/lib/constants";
import { formatDate, formatIDR } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Neraca Saldo" };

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

const PAGE_SIZE = 50;

function money(value: number): string {
  return value === 0 ? "—" : formatIDR(value);
}

export default async function TrialBalancePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requirePagePermission("reports.accounting.view");
  const params = await searchParams;

  const from = parseDay(single(params.from));
  const to = parseDay(single(params.to)) ?? new Date();
  const q = single(params.q);
  const page = Math.max(1, Number.parseInt(single(params.page) || "1", 10) || 1);

  const report = await getTrialBalance({
    companyId: user.companyId,
    from,
    to,
    q: q || undefined,
    page,
    pageSize: PAGE_SIZE,
  });

  const buildHref = (nextPage: number) => {
    const sp = new URLSearchParams();
    if (from) sp.set("from", single(params.from));
    if (single(params.to)) sp.set("to", single(params.to));
    if (q) sp.set("q", q);
    sp.set("page", String(nextPage));
    return `/reports/trial-balance?${sp.toString()}`;
  };

  const periodLabel = from
    ? `${formatDate(from.toISOString().slice(0, 10))} – ${formatDate(to.toISOString().slice(0, 10))}`
    : `s.d. ${formatDate(to.toISOString().slice(0, 10))}`;

  return (
    <div>
      <PageHeader
        eyebrow="Laporan"
        title="Neraca Saldo"
        description="Total debit dan kredit per akun berdasarkan jurnal yang sudah diposting. Transaksi batal direpresentasikan oleh jurnal pembaliknya."
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Periode laporan
          </p>
          <p className="text-[13px] font-medium">{periodLabel}</p>
        </div>
        <Suspense>
          <TrialBalanceFilters
            to={single(params.to) || to.toISOString().slice(0, 10)}
            from={single(params.from)}
            q={q}
          />
        </Suspense>
      </div>

      {report.imbalanced ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/5 px-4 py-3">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" />
          <p className="text-[12px] text-rose-700">
            <span className="font-semibold">Neraca saldo tidak balance.</span>{" "}
            Total debit akhir {formatIDR(report.totals.endingDebit)} ≠ total
            kredit akhir {formatIDR(report.totals.endingCredit)}. Periksa jurnal
            yang diposting — kemungkinan ada ketidakseimbangan pada buku besar.
          </p>
        </div>
      ) : null}

      <SectionCard
        title="Neraca Saldo"
        description={`${report.total} akun ditampilkan. Saldo awal = posisi sebelum ${from ? formatDate(from.toISOString().slice(0, 10)) : "awal"}; mutasi periode = gerakan debit/kredit dalam rentang tanggal.`}
      >
        {report.total === 0 ? (
          <EmptyState
            title="Belum ada aktivitas jurnal"
            description="Neraca saldo akan terisi setelah ada jurnal yang diposting, termasuk saldo awal."
            className="border-0 bg-transparent py-12"
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Kode</TableHead>
                    <TableHead>Akun</TableHead>
                    <TableHead>Tipe</TableHead>
                    <TableHead className="text-right">Debit Awal</TableHead>
                    <TableHead className="text-right">Kredit Awal</TableHead>
                    <TableHead className="text-right">Debit Periode</TableHead>
                    <TableHead className="text-right">Kredit Periode</TableHead>
                    <TableHead className="text-right">Debit Akhir</TableHead>
                    <TableHead className="text-right">Kredit Akhir</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.rows.map((row) => (
                    <TableRow key={row.accountId}>
                      <TableCell className="font-mono text-[11px] text-muted-foreground">
                        <Link
                          href={`/reports/general-ledger?account=${row.accountId}`}
                          className="hover:text-primary hover:underline"
                        >
                          {row.code}
                        </Link>
                      </TableCell>
                      <TableCell className="text-[12px]">
                        <span className="font-medium">{row.name}</span>
                        {!row.isActive ? (
                          <span className="ml-1.5 text-[9.5px] text-muted-foreground">
                            (nonaktif)
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={cn(
                            "border px-1.5 py-0 text-[9.5px] font-medium",
                            ACCOUNT_TYPE_BADGE[row.type as keyof typeof ACCOUNT_TYPE_BADGE] ??
                              "border-border",
                          )}
                        >
                          {ACCOUNT_TYPE_LABELS[row.type as keyof typeof ACCOUNT_TYPE_LABELS] ??
                            row.type}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(row.openingDebit)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(row.openingCredit)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(row.periodDebit)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(row.periodCredit)}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {money(row.endingDebit)}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {money(row.endingCredit)}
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
                      {formatIDR(report.totals.openingDebit)}
                    </TableCell>
                    <TableCell className="text-right text-[12px] font-semibold tabular-nums">
                      {formatIDR(report.totals.openingCredit)}
                    </TableCell>
                    <TableCell className="text-right text-[12px] font-semibold tabular-nums">
                      {formatIDR(report.totals.periodDebit)}
                    </TableCell>
                    <TableCell className="text-right text-[12px] font-semibold tabular-nums">
                      {formatIDR(report.totals.periodCredit)}
                    </TableCell>
                    <TableCell className="text-right text-[12px] font-semibold tabular-nums">
                      {formatIDR(report.totals.endingDebit)}
                    </TableCell>
                    <TableCell className="text-right text-[12px] font-semibold tabular-nums">
                      {formatIDR(report.totals.endingCredit)}
                    </TableCell>
                  </TableRow>
                </tfoot>
              </Table>
            </div>
            <div className="mt-4">
              <Pagination
                page={report.page}
                pageCount={report.pageCount}
                total={report.total}
                pageSize={report.pageSize}
                buildHref={buildHref}
              />
            </div>
          </>
        )}
      </SectionCard>
    </div>
  );
}
