import type { Metadata } from "next";
import Link from "next/link";
import { BookOpenCheck, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { JournalFilters } from "./journal-filters";
import { requirePagePermission } from "@/lib/auth-guards";
import { getJournalList } from "@/lib/queries/journals";
import { JOURNAL_SOURCE_LABELS, JOURNAL_STATUS_LABELS } from "@/lib/constants";
import { formatDateTime, formatIDR } from "@/lib/format";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const metadata: Metadata = { title: "Jurnal Umum" };

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function single(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export default async function JournalsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requirePagePermission("journals.view");
  const params = await searchParams;

  const q = single(params.q);
  const sourceType = single(params.source);
  const parsedPage = Number.parseInt(single(params.page), 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const list = await getJournalList({
    companyId: user.companyId,
    sourceType: sourceType || undefined,
    q: q || undefined,
    page,
  });

  function buildHref(target: number): string {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    if (sourceType) query.set("source", sourceType);
    if (target > 1) query.set("page", String(target));
    const qs = query.toString();
    return qs ? `/journals?${qs}` : "/journals";
  }

  return (
    <div>
      <PageHeader
        eyebrow="Akuntansi"
        title="Jurnal Umum"
        description="Jurnal otomatis yang dihasilkan dari transaksi penjualan dan penerimaan pembelian. Jurnal yang tercatat tidak dapat diubah."
      />

      <SectionCard title="Daftar Jurnal" description="Jurnal otomatis dari transaksi bisnis.">
        <div className="mb-4">
          <JournalFilters q={q} sourceType={sourceType} />
        </div>

        {list.items.length === 0 ? (
          <EmptyState
            icon={<BookOpenCheck className="size-6" />}
            title="Belum ada jurnal"
            description="Jurnal akan dibuat otomatis saat ada penjualan atau penerimaan pembelian baru."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>No. Jurnal</TableHead>
                    <TableHead>Tanggal</TableHead>
                    <TableHead>Sumber</TableHead>
                    <TableHead>Keterangan</TableHead>
                    <TableHead className="text-right">Jumlah Debit</TableHead>
                    <TableHead className="text-right">Baris</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.items.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="font-medium">
                        <Link
                          href={`/journals/${entry.id}`}
                          className="hover:underline"
                        >
                          {entry.entryNumber}
                        </Link>
                      </TableCell>
                      <TableCell>{formatDateTime(entry.entryDate)}</TableCell>
                      <TableCell>
                        {JOURNAL_SOURCE_LABELS[entry.sourceType] ??
                          entry.sourceType}
                        {entry.reversesEntryId ? " (Reversal)" : ""}
                      </TableCell>
                      <TableCell className="max-w-64 truncate">
                        {entry.description}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatIDR(entry.totalDebit)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {entry.lineCount}
                      </TableCell>
                      <TableCell>
                        {JOURNAL_STATUS_LABELS[entry.status] ?? entry.status}
                      </TableCell>
                      <TableCell>
                        <Link
                          href={`/journals/${entry.id}`}
                          aria-label={`Detail ${entry.entryNumber}`}
                        >
                          <ChevronRight className="size-4 text-muted-foreground" />
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <Pagination
              page={list.page}
              pageCount={list.pageCount}
              total={list.total}
              pageSize={list.pageSize}
              buildHref={buildHref}
            />
          </>
        )}
      </SectionCard>
    </div>
  );
}
