import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { Button } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth-guards";
import { getJournalDetail } from "@/lib/queries/journals";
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

export const metadata: Metadata = { title: "Detail Jurnal" };

export const dynamic = "force-dynamic";

export default async function JournalDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePagePermission("journals.view");
  const { id } = await params;
  const journal = await getJournalDetail(user.companyId, id);

  if (!journal) notFound();

  return (
    <div>
      <PageHeader
        eyebrow="Akuntansi"
        title={journal.entryNumber}
        description={journal.description}
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link href="/journals">
              <ArrowLeft className="size-4" />
              Kembali ke Jurnal
            </Link>
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard title="Informasi Jurnal" className="lg:col-span-1">
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-muted-foreground">Tanggal</dt>
              <dd>{formatDateTime(journal.entryDate)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Sumber</dt>
              <dd>
                {JOURNAL_SOURCE_LABELS[journal.sourceType] ??
                  journal.sourceType}
                {journal.reversesEntryId ? " (Reversal)" : ""}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Status</dt>
              <dd>{JOURNAL_STATUS_LABELS[journal.status] ?? journal.status}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Dicatat oleh</dt>
              <dd>{journal.createdByName}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Dibuat pada</dt>
              <dd>{formatDateTime(journal.createdAt)}</dd>
            </div>
            {journal.memo ? (
              <div>
                <dt className="text-muted-foreground">Memo</dt>
                <dd>{journal.memo}</dd>
              </div>
            ) : null}
            {journal.reversesEntryId ? (
              <div>
                <dt className="text-muted-foreground">Membalik jurnal</dt>
                <dd>
                  <Link
                    href={`/journals/${journal.reversesEntryId}`}
                    className="text-primary hover:underline"
                  >
                    Lihat jurnal asal
                  </Link>
                </dd>
              </div>
            ) : null}
            {journal.reversedByEntryId ? (
              <div>
                <dt className="text-muted-foreground">Dibalik oleh</dt>
                <dd>
                  <Link
                    href={`/journals/${journal.reversedByEntryId}`}
                    className="text-primary hover:underline"
                  >
                    Lihat jurnal reversal
                  </Link>
                </dd>
              </div>
            ) : null}
          </dl>
        </SectionCard>

        <SectionCard title="Baris Jurnal" className="lg:col-span-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Akun</TableHead>
                <TableHead>Nama Akun</TableHead>
                <TableHead className="text-right">Debit</TableHead>
                <TableHead className="text-right">Kredit</TableHead>
                <TableHead>Memo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {journal.lines.map((line) => (
                <TableRow key={line.id}>
                  <TableCell className="font-medium">
                    {line.accountCode}
                  </TableCell>
                  <TableCell>{line.accountName}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {line.debit > 0 ? formatIDR(line.debit) : "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {line.credit > 0 ? formatIDR(line.credit) : "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {line.memo ?? "—"}
                  </TableCell>
                </TableRow>
              ))}
              <TableRow className="font-semibold">
                <TableCell colSpan={2}>Total</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatIDR(journal.totalDebit)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatIDR(journal.totalCredit)}
                </TableCell>
                <TableCell />
              </TableRow>
            </TableBody>
          </Table>
        </SectionCard>
      </div>
    </div>
  );
}
