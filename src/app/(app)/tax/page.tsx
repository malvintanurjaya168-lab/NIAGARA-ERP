import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { requirePagePermission } from "@/lib/auth-guards";
import { getTaxDashboard } from "@/lib/queries/tax";
import { formatIDR } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { TAX_MAPPING_LABELS, TAX_MAPPING_ACCOUNT_TYPE, TAX_MAPPING_PURPOSES } from "@/lib/tax/accounts";

export const metadata: Metadata = { title: "Pajak" };
export const dynamic = "force-dynamic";

const TAX_TYPE_LABELS: Record<string, string> = {
  PPH_FINAL: "PPh Final UMKM",
  PPN: "PPN",
  PPH21: "PPh 21",
  PPH23: "PPh 23",
};

export default async function TaxDashboardPage() {
  const user = await requirePagePermission("tax.view");
  const d = await getTaxDashboard(user.companyId);

  const cards = [
    { label: "Omzet kena PPN (bln ini, net)", value: d.monthRevenue },
    { label: "PPN Keluaran (bln ini)", value: d.monthOutputVat },
    { label: "PPN Masukan (kumulatif)", value: d.inputVatTotal },
    { label: "PPh Final YTD", value: d.pphFinalYtd },
    { label: "PPh 21 dipotong YTD", value: d.pph21Ytd },
    { label: "PPh 23 dipotong YTD", value: d.pph23Ytd },
    { label: "Total pelunasan YTD", value: d.settledYtd },
  ];

  const missing: string[] = [];
  if (!d.profile) missing.push("Profil pajak perusahaan belum diatur");
  if (d.missingMappings.length > 0) {
    missing.push(
      `Pemetaan akun pajak belum lengkap (${d.mappingCount}/${TAX_MAPPING_PURPOSES.length}): ${d.missingMappings.map((p) => `${TAX_MAPPING_LABELS[p]} (${TAX_MAPPING_ACCOUNT_TYPE[p]})`).join(", ")}`,
    );
  }
  if (d.profile && !d.profile.pkpStatus) missing.push("Status PKP belum diaktifkan (PPN tidak dihitung)");
  if (d.profile && d.profile.pphFinalRegime !== "FINAL_UMKM") missing.push("Skema PPh Final UMKM tidak dipilih");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pajak"
        description={`Periode ${d.period} — PPN, PPh Final UMKM, PPh 21, dan PPh 23`}
      />

      {missing.length > 0 && (
        <SectionCard title="Konfigurasi belum lengkap">
          <ul className="list-disc space-y-1 pl-5 text-sm text-amber-700">
            {missing.map((m) => <li key={m}>{m}</li>)}
          </ul>
          <Link href="/settings/tax" className="mt-3 inline-block text-sm font-medium text-primary underline">
            Buka Pengaturan Pajak
          </Link>
        </SectionCard>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <SectionCard key={c.label} title={c.label}>
            <p className="text-xl font-semibold">Rp {formatIDR(Number(c.value))}</p>
          </SectionCard>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <SectionCard title="Navigasi modul">
          <div className="flex flex-wrap gap-2">
            {[
              ["/tax/ppn", "PPN"],
              ["/tax/pph-final", "PPh Final UMKM"],
              ["/tax/payroll", "PPh 21 Payroll"],
              ["/tax/withholding", "PPh 23"],
              ["/tax/settlements", "Pelunasan"],
            ].map(([href, label]) => (
              <Link key={href} href={href}
                className="rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted">
                {label}
              </Link>
            ))}
          </div>
        </SectionCard>

        <SectionCard title="Penetapan terbaru">
          {d.recentAssessments.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada penetapan pajak.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {d.recentAssessments.map((a) => (
                <li key={a.id} className="flex items-center justify-between">
                  <span>{TAX_TYPE_LABELS[a.taxType] ?? a.taxType} · {a.period}</span>
                  <span className="flex items-center gap-2">
                    <Badge variant={a.status === "POSTED" ? "default" : "secondary"}>{a.status}</Badge>
                    Rp {formatIDR(Number(a.taxAmount))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
