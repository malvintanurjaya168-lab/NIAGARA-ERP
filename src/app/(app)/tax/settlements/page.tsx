import type { Metadata } from "next";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { Button } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth-guards";
import { getSettlements, getTaxSettingsData } from "@/lib/queries/tax";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatIDR, formatDate } from "@/lib/format";
import { SettlementForm } from "./settlement-form";
import { prisma } from "@/lib/prisma";

export const metadata: Metadata = { title: "Pelunasan Pajak" };
export const dynamic = "force-dynamic";

export default async function SettlementsPage() {
  const user = await requirePagePermission("tax.view");
  const [settlements, { accounts }] = await Promise.all([
    getSettlements(user.companyId),
    getTaxSettingsData(user.companyId),
  ]);
  const canManage = user.role === "OWNER" || user.role === "FINANCE";
  const assetAccounts = accounts.filter((a) => a.type === "ASSET");
  const period = new Date().toISOString().slice(0, 7);

  // Outstanding per tax type for the current period.
  const outstandingRows = await prisma.taxAssessment.groupBy({
    by: ["taxType"],
    where: { companyId: user.companyId, period, status: "POSTED" },
    _sum: { taxAmount: true },
  });
  const settledRows = await prisma.taxSettlement.groupBy({
    by: ["taxType"],
    where: { companyId: user.companyId, period },
    _sum: { amount: true },
  });
  const settledMap = new Map(settledRows.map((s) => [s.taxType, Number(s._sum.amount ?? 0)]));
  const outstanding = outstandingRows.map((o) => ({
    taxType: o.taxType,
    assessed: Number(o._sum.taxAmount ?? 0),
    settled: settledMap.get(o.taxType) ?? 0,
    remaining: Number(o._sum.taxAmount ?? 0) - (settledMap.get(o.taxType) ?? 0),
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pelunasan Pajak"
        description="Pencatatan pembayaran pajak ke negara (bukan eksekusi pembayaran)"
        actions={
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <a href="/tax/export?report=settlements" download>
              <Download className="size-3.5" /> CSV
            </a>
          </Button>
        }
      />

      {canManage && assetAccounts.length > 0 && (
        <SectionCard title="Catat pelunasan">
          <SettlementForm period={period} accounts={assetAccounts} />
        </SectionCard>
      )}

      <SectionCard title={`Kewajiban periode ${period}`}>
        {outstanding.length === 0 ? (
          <p className="text-sm text-muted-foreground">Tidak ada penetapan POSTED pada periode ini.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {outstanding.map((o) => (
              <li key={o.taxType} className="flex justify-between">
                <span>{o.taxType}</span>
                <span>Ditentukan Rp {formatIDR(o.assessed)} · Dibayar Rp {formatIDR(o.settled)} · <b>Sisa Rp {formatIDR(o.remaining)}</b></span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard title="Riwayat pelunasan">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Tanggal bayar</TableHead><TableHead>Jenis</TableHead><TableHead>Periode</TableHead>
            <TableHead>Jumlah</TableHead><TableHead>Kode billing</TableHead><TableHead>Bukti</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {settlements.map((s) => (
              <TableRow key={s.id}>
                <TableCell>{formatDate(s.paidAt)}</TableCell>
                <TableCell>{s.taxType}</TableCell>
                <TableCell>{s.period}</TableCell>
                <TableCell>Rp {formatIDR(Number(s.amount))}</TableCell>
                <TableCell className="text-xs">{s.billingCode ?? "—"}</TableCell>
                <TableCell className="text-xs">{s.evidenceRef ?? "—"}</TableCell>
              </TableRow>
            ))}
            {settlements.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Belum ada pelunasan.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </SectionCard>
    </div>
  );
}
