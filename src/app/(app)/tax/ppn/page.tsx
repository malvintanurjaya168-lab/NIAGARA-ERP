import type { Metadata } from "next";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { Button } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth-guards";
import { getPpnAssessments, getPpnRegister } from "@/lib/queries/tax";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatIDR, formatDate } from "@/lib/format";
import { AssessPpnButton } from "./ppn-controls";
import { VoidAssessmentButton } from "../pph-final/pph-final-controls";

export const metadata: Metadata = { title: "PPN" };
export const dynamic = "force-dynamic";

export default async function PpnPage({
  searchParams,
}: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePagePermission("tax.view");
  const sp = await searchParams;
  const filterPeriod = sp.period && /^\d{4}-\d{2}$/.test(sp.period) ? sp.period : undefined;
  const assessPeriod = filterPeriod ?? new Date().toISOString().slice(0, 7);
  const [register, assessments] = await Promise.all([
    getPpnRegister(user.companyId, filterPeriod),
    getPpnAssessments(user.companyId),
  ]);
  const { outputLines, inputReceipts } = register;
  const canManage = user.role === "OWNER" || user.role === "FINANCE";
  const postedThisPeriod = assessments.some((a) => a.period === assessPeriod && a.status === "POSTED");

  const outVat = outputLines.reduce((s, l) => s + Number(l.vatAmount ?? 0), 0);
  const inVat = inputReceipts.reduce((s, r) => s + Number(r.inputVatAmount), 0);
  const recoverable = inputReceipts.filter((r) => r.vatRecoverable).reduce((s, r) => s + Number(r.inputVatAmount), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="PPN"
        description={`Register PPN keluaran & masukan${filterPeriod ? ` — ${filterPeriod}` : ""}`}
        actions={
          <>
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <a href={`/tax/export?report=ppn${filterPeriod ? `&period=${filterPeriod}` : ""}`} download>
                <Download className="size-3.5" /> Register CSV
              </a>
            </Button>
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <a href={`/tax/export?report=ppn-summary${filterPeriod ? `&period=${filterPeriod}` : ""}`} download>
                <Download className="size-3.5" /> Ringkasan CSV
              </a>
            </Button>
          </>
        }
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <SectionCard title="PPN Keluaran"><p className="text-lg font-semibold">Rp {formatIDR(outVat)}</p></SectionCard>
        <SectionCard title="PPN Masukan"><p className="text-lg font-semibold">Rp {formatIDR(inVat)}</p></SectionCard>
        <SectionCard title="PPN Masukan dapat dikreditkan"><p className="text-lg font-semibold">Rp {formatIDR(recoverable)}</p></SectionCard>
      </div>

      <SectionCard title={`Penetapan PPN periode ${assessPeriod}`}>
        <p className="mb-3 text-sm text-muted-foreground">
          PPN Keluaran dikurangi PPN Masukan yang dapat dikreditkan; kelebihan PPN Masukan dibawa sebagai sisa kredit periode berikutnya.
        </p>
        {canManage && <AssessPpnButton period={assessPeriod} disabled={postedThisPeriod} />}
        {postedThisPeriod && (
          <p className="mt-2 text-sm text-muted-foreground">Periode ini sudah memiliki penetapan POSTED.</p>
        )}
      </SectionCard>

      <SectionCard title="Riwayat penetapan PPN">
        {assessments.length === 0 ? (
          <p className="text-sm text-muted-foreground">Belum ada penetapan PPN.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Periode</TableHead>
                <TableHead>PPN Keluaran</TableHead>
                <TableHead>PPN Masukan</TableHead>
                <TableHead>Dioffset</TableHead>
                <TableHead>Sisa kredit</TableHead>
                <TableHead>PPN Kurang Bayar</TableHead>
                <TableHead>Status</TableHead>
                {canManage && <TableHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {assessments.map((a) => {
                const d = (a.details ?? {}) as Record<string, unknown>;
                return (
                  <TableRow key={a.id}>
                    <TableCell className="font-medium">{a.period}</TableCell>
                    <TableCell>Rp {formatIDR(Number(d.outputVat ?? 0))}</TableCell>
                    <TableCell>Rp {formatIDR(Number(d.recoverableInputVat ?? 0))}</TableCell>
                    <TableCell>Rp {formatIDR(Number(d.applied ?? 0))}</TableCell>
                    <TableCell>Rp {formatIDR(Number(d.closingCarryForward ?? 0))}</TableCell>
                    <TableCell>Rp {formatIDR(Number(a.taxAmount))}</TableCell>
                    <TableCell>{a.status}</TableCell>
                    {canManage && a.status === "POSTED" && (
                      <TableCell><VoidAssessmentButton assessmentId={a.id} /></TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </SectionCard>

      <SectionCard title="Transaksi kena PPN (keluaran)">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Tanggal</TableHead><TableHead>No. transaksi</TableHead><TableHead>Produk</TableHead>
            <TableHead>DPP</TableHead><TableHead>Tarif</TableHead><TableHead>PPN</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {outputLines.map((l) => (
              <TableRow key={l.id}>
                <TableCell className="text-xs">{formatDate(l.sale.soldAt)}</TableCell>
                <TableCell>{l.sale.transactionNumber}</TableCell>
                <TableCell>{l.productNameSnapshot}</TableCell>
                <TableCell>Rp {formatIDR(Number(l.netAmount ?? 0))}</TableCell>
                <TableCell>{l.vatRate ? `${(Number(l.vatRate) * 100).toFixed(2)}%` : "—"}</TableCell>
                <TableCell>Rp {formatIDR(Number(l.vatAmount ?? 0))}</TableCell>
              </TableRow>
            ))}
            {outputLines.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Tidak ada transaksi PPN.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </SectionCard>

      <SectionCard title="Faktur pajak masukan (penerimaan)">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Tanggal</TableHead><TableHead>No. penerimaan</TableHead><TableHead>No. faktur pajak</TableHead>
            <TableHead>PPN masukan</TableHead><TableHead>Dapat dikreditkan</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {inputReceipts.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="text-xs">{formatDate(r.receivedAt)}</TableCell>
                <TableCell>{r.receiptNumber} ({r.purchase.purchaseNumber})</TableCell>
                <TableCell>{r.taxInvoiceNumber ?? "—"}</TableCell>
                <TableCell>Rp {formatIDR(Number(r.inputVatAmount))}</TableCell>
                <TableCell>{r.vatRecoverable ? "Ya" : "Tidak"}</TableCell>
              </TableRow>
            ))}
            {inputReceipts.length === 0 && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Tidak ada PPN masukan tercatat.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </SectionCard>
    </div>
  );
}
