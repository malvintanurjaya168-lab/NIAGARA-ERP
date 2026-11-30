import type { Metadata } from "next";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { Button } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth-guards";
import { getWithholdingRegister } from "@/lib/queries/tax";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatIDR, formatDate } from "@/lib/format";
import { PPH23_OBJECT_LABELS } from "@/lib/tax/engine";

export const metadata: Metadata = { title: "PPh 23" };
export const dynamic = "force-dynamic";

export default async function WithholdingPage() {
  const user = await requirePagePermission("tax.view");
  const rows = await getWithholdingRegister(user.companyId);
  const total = rows.reduce((s, r) => s + Number(r.taxAmount), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="PPh 23"
        description="Register pemotongan PPh Pasal 23 (UU HPP)"
        actions={
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <a href="/tax/export?report=withholding" download>
              <Download className="size-3.5" /> CSV
            </a>
          </Button>
        }
      />
      <SectionCard title={`Total dipotong: Rp ${formatIDR(total)}`}>
        <Table>
          <TableHeader><TableRow>
            <TableHead>Tanggal</TableHead><TableHead>Sumber</TableHead><TableHead>Objek</TableHead>
            <TableHead>Dasar</TableHead><TableHead>Tarif</TableHead><TableHead>PPh 23</TableHead><TableHead>Periode</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="text-xs">{formatDate(r.createdAt)}</TableCell>
                <TableCell className="text-xs">{r.sourceType} · {r.sourceId.slice(0, 8)}</TableCell>
                <TableCell>{PPH23_OBJECT_LABELS[r.objectKey as keyof typeof PPH23_OBJECT_LABELS] ?? r.objectKey}</TableCell>
                <TableCell>Rp {formatIDR(Number(r.baseAmount))}</TableCell>
                <TableCell>{(Number(r.rate) * 100).toFixed(2)}%</TableCell>
                <TableCell>Rp {formatIDR(Number(r.taxAmount))}</TableCell>
                <TableCell>{r.period}</TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Belum ada pemotongan PPh 23.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </SectionCard>
    </div>
  );
}
