import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { GeneralLedgerFilters } from "./general-ledger-filters";
import { GeneralLedgerAccountSelect } from "./account-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { requirePagePermission } from "@/lib/auth-guards";
import { getGeneralLedger } from "@/lib/queries/accounting-reports";
import { prisma } from "@/lib/prisma";
import { ACCOUNT_TYPE_BADGE, ACCOUNT_TYPE_LABELS, JOURNAL_SOURCE_LABELS } from "@/lib/constants";
import { formatDate, formatIDR } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Buku Besar" };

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

export default async function GeneralLedgerPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requirePagePermission("reports.accounting.view");
  const params = await searchParams;

  const accounts = await prisma.account.findMany({
    where: { companyId: user.companyId },
    orderBy: [{ code: "asc" }],
    select: { id: true, code: true, name: true, type: true, isActive: true },
  });

  const accountId = single(params.account);
  const from = parseDay(single(params.from));
  const to = parseDay(single(params.to));
  const q = single(params.q);
  const page = Math.max(1, Number.parseInt(single(params.page) || "1", 10) || 1);

  const selectedAccount = accountId
    ? accounts.find((a) => a.id === accountId)
    : undefined;

  const ledger = selectedAccount
    ? await getGeneralLedger({
        companyId: user.companyId,
        accountId: selectedAccount.id,
        from,
        to,
        q: q || undefined,
        page,
        pageSize: PAGE_SIZE,
      })
    : null;

  const buildHref = (nextPage: number) => {
    const sp = new URLSearchParams();
    if (selectedAccount) sp.set("account", selectedAccount.id);
    if (single(params.from)) sp.set("from", single(params.from));
    if (single(params.to)) sp.set("to", single(params.to));
    if (q) sp.set("q", q);
    sp.set("page", String(nextPage));
    return `/reports/general-ledger?${sp.toString()}`;
  };

  return (
    <div>
      <PageHeader
        eyebrow="Laporan"
        title="Buku Besar"
        description="Mutasi dan saldo berjalan per akun berdasarkan jurnal yang sudah diposting. Saldo awal dihitung dari seluruh jurnal sebelum periode terpilih."
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Suspense>
          <GeneralLedgerAccountSelect
            accounts={accounts}
            current={accountId}
          />
        </Suspense>
        {ledger ? (
          <Suspense>
            <GeneralLedgerFilters
              from={single(params.from)}
              to={single(params.to)}
              q={q}
            />
          </Suspense>
        ) : null}
      </div>

      {!selectedAccount ? (
        <SectionCard title="Pilih Akun">
          <EmptyState
            title="Belum ada akun dipilih"
            description="Pilih akun dari bagan akun untuk melihat buku besar dan saldo berjalannya."
            className="border-0 bg-transparent py-12"
          />
        </SectionCard>
      ) : ledger ? (
        <>
          {ledger.preLedgerWarning ? (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
              <p className="text-[12px] text-amber-700">
                Periode yang dipilih dimulai sebelum aktivitas jurnal pertama
                perusahaan. Laporan ini tidak dapat dianggap lengkap secara
                historis — saldo awal belum termasuk transaksi sebelum sistem
                akuntansi ini digunakan.
              </p>
            </div>
          ) : null}

          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border/70 bg-card px-4 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Akun
              </p>
              <p className="mt-1 text-[13px] font-medium">
                {ledger.account!.code} — {ledger.account!.name}
              </p>
              <Badge
                variant="outline"
                className={cn(
                  "mt-1.5 border px-1.5 py-0 text-[9.5px] font-medium",
                  ACCOUNT_TYPE_BADGE[ledger.account!.type as keyof typeof ACCOUNT_TYPE_BADGE] ??
                    "border-border",
                )}
              >
                {ACCOUNT_TYPE_LABELS[ledger.account!.type as keyof typeof ACCOUNT_TYPE_LABELS] ??
                  ledger.account!.type}
              </Badge>
            </div>
            <div className="rounded-xl border border-border/70 bg-card px-4 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Saldo Awal
              </p>
              <p className="mt-1 text-[18px] font-semibold tabular-nums">
                {formatIDR(ledger.openingBalance)}
              </p>
              <p className="text-[10.5px] text-muted-foreground">
                Normal {ledger.normalBalance === "debit" ? "debit" : "kredit"}
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-card px-4 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Saldo Akhir
              </p>
              <p className="mt-1 text-[18px] font-semibold tabular-nums">
                {formatIDR(ledger.closingBalance)}
              </p>
              <p className="text-[10.5px] text-muted-foreground">
                Setelah {ledger.total} baris mutasi
              </p>
            </div>
          </div>

          <SectionCard
            title="Mutasi Akun"
            description="Saldo berjalan dihitung dari seluruh jurnal sebelum periode, bukan hanya halaman yang terlihat."
          >
            {ledger.total === 0 ? (
              <EmptyState
                title="Tidak ada mutasi"
                description="Tidak ada pergerakan jurnal untuk akun ini pada filter yang dipilih."
                className="border-0 bg-transparent py-10"
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Tanggal</TableHead>
                        <TableHead>No. Jurnal</TableHead>
                        <TableHead>Sumber</TableHead>
                        <TableHead>Deskripsi</TableHead>
                        <TableHead className="text-right">Debit</TableHead>
                        <TableHead className="text-right">Kredit</TableHead>
                        <TableHead className="text-right">Saldo Berjalan</TableHead>
                        <TableHead>Oleh</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {ledger.rows.map((row) => (
                        <TableRow key={row.lineId}>
                          <TableCell className="whitespace-nowrap text-muted-foreground">
                            {formatDate(row.entryDate)}
                          </TableCell>
                          <TableCell className="font-medium">
                            <Link
                              href={`/journals/${row.journalEntryId}`}
                              className="text-primary hover:underline"
                            >
                              {row.entryNumber}
                            </Link>
                          </TableCell>
                          <TableCell className="text-[11px] text-muted-foreground">
                            {JOURNAL_SOURCE_LABELS[row.sourceType] ?? row.sourceType}
                          </TableCell>
                          <TableCell className="max-w-[220px] truncate text-[12px]">
                            {row.description}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {row.debit > 0 ? formatIDR(row.debit) : "—"}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {row.credit > 0 ? formatIDR(row.credit) : "—"}
                          </TableCell>
                          <TableCell className="text-right font-medium tabular-nums">
                            {formatIDR(row.runningBalance)}
                          </TableCell>
                          <TableCell className="text-[11px] text-muted-foreground">
                            {row.createdByName ?? "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <div className="mt-4">
                  <Pagination
                    page={ledger.page}
                    pageCount={ledger.pageCount}
                    total={ledger.total}
                    pageSize={ledger.pageSize}
                    buildHref={buildHref}
                  />
                </div>
              </>
            )}
          </SectionCard>
        </>
      ) : null}
    </div>
  );
}
