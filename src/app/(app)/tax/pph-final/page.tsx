import type { Metadata } from "next";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { Button } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth-guards";
import { getPphFinalHistory, getTaxSettingsData } from "@/lib/queries/tax";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { formatIDR, formatDate } from "@/lib/format";
import { AssessButton, VoidAssessmentButton } from "./pph-final-controls";

export const metadata: Metadata = { title: "PPh Final UMKM" };
export const dynamic = "force-dynamic";

export default async function PphFinalPage({
  searchParams,
}: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePagePermission("tax.view");
  const sp = await searchParams;
  const period = /^\d{4}-\d{2}$/.test(sp.period ?? "") ? sp.period! : new Date().toISOString().slice(0, 7);
  const [history, { profile }] = await Promise.all([
    getPphFinalHistory(user.companyId),
    getTaxSettingsData(user.companyId),
  ]);
  const canManage = user.role === "OWNER" || user.role === "FINANCE";
  const postedThisPeriod = history.some((h) => h.period === period && h.status === "POSTED");

  return (
    <div className="space-y-6">
      <PageHeader
        title="PPh Final UMKM"
        description="Penetapan bulanan 0,5% atas omzet (PP 55/2022 jo. PP 20/2026)"
        actions={
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <a href="/tax/export?report=pph-final" download>
              <Download className="size-3.5" /> CSV
            </a>
          </Button>
        }
      />

      <SectionCard title={`Penetapan periode ${period}`}>
        <div className="mb-4 flex flex-wrap gap-4 text-sm">
          <span>Rezim: <b>{profile?.pphFinalRegime ?? "—"}</b></span>
          <span>Entitas: <b>{profile?.pphFinalEntityType ?? "—"}</b></span>
          <span>Turnover eksternal dikonfirmasi: <b>{profile?.pphFinalExternalTurnoverConfirmed ? "Ya" : "Belum"}</b></span>
        </div>
        {canManage && (
          <AssessButton period={period} disabled={postedThisPeriod} />
        )}
        {postedThisPeriod && (
          <p className="mt-2 text-sm text-muted-foreground">Periode ini sudah memiliki penetapan POSTED.</p>
        )}
      </SectionCard>

      <SectionCard title="Riwayat penetapan">
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">Belum ada penetapan.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Periode</TableHead>
                <TableHead>Omzet</TableHead>
                <TableHead>PPh Final</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Versi aturan</TableHead>
                <TableHead>Diposting</TableHead>
                {canManage && <TableHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {history.map((h) => {
                const details = (h.details ?? {}) as Record<string, unknown>;
                const flags = (details.flags as string[]) ?? [];
                return (
                  <TableRow key={h.id}>
                    <TableCell className="font-medium">{h.period}</TableCell>
                    <TableCell>Rp {formatIDR(Number(h.taxableBase))}</TableCell>
                    <TableCell>Rp {formatIDR(Number(h.taxAmount))}</TableCell>
                    <TableCell>
                      <Badge variant={h.status === "POSTED" ? "default" : "secondary"}>{h.status}</Badge>
                      {flags.length > 0 && <span className="ml-1 text-xs text-amber-600" title={flags.join("\n")}>⚠</span>}
                    </TableCell>
                    <TableCell className="text-xs">{h.ruleVersion ?? "—"}</TableCell>
                    <TableCell className="text-xs">{h.assessedAt ? formatDate(h.assessedAt) : "—"}</TableCell>
                    {canManage && (
                      <TableCell>
                        {h.status === "POSTED" && (
                          <VoidAssessmentButton assessmentId={h.id} />
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </SectionCard>
    </div>
  );
}
