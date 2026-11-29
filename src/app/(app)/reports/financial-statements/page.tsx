import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpenText, FileSpreadsheet, Landmark, Scale } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { requirePagePermission } from "@/lib/auth-guards";

export const metadata: Metadata = { title: "Laporan Keuangan" };

export const dynamic = "force-dynamic";

const STATEMENTS = [
  {
    href: "/reports/balance-sheet",
    icon: Landmark,
    title: "Laporan Posisi Keuangan",
    description:
      "Posisi aset, liabilitas, dan ekuitas per tanggal laporan dengan perbandingan periode sebelumnya.",
  },
  {
    href: "/reports/income-statement",
    icon: Scale,
    title: "Laporan Laba Rugi",
    description:
      "Pendapatan dan beban periode berjalan, termasuk perlakuan jurnal pembalik transaksi batal.",
  },
  {
    href: "/reports/financial-notes",
    icon: BookOpenText,
    title: "Catatan atas Laporan Keuangan (CALK)",
    description:
      "Pengungkapan SAK EMKM: kebijakan akuntansi, rincian akun material, dan narasi yang dapat diedit.",
  },
];

export default async function FinancialStatementsPage() {
  await requirePagePermission("reports.accounting.view");

  return (
    <div>
      <PageHeader
        eyebrow="Laporan"
        title="Laporan Keuangan"
        description="Laporan keuangan SAK EMKM yang diturunkan sepenuhnya dari jurnal yang sudah diposting — tidak ada perhitungan ulang dari dokumen sumber."
      />

      <div className="grid gap-4 md:grid-cols-3">
        {STATEMENTS.map((s) => (
          <Link key={s.href} href={s.href} className="group">
            <SectionCard title={s.title} className="h-full transition-colors group-hover:border-primary/40">
              <div className="flex items-start justify-between gap-3">
                <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <s.icon className="size-5" />
                </div>
                <ArrowRight className="mt-1 size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
              </div>
              <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
                {s.description}
              </p>
            </SectionCard>
          </Link>
        ))}
      </div>

      <div className="mt-4 flex items-start gap-2 rounded-xl border border-border bg-muted/40 px-4 py-3">
        <FileSpreadsheet className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <p className="text-[12px] text-muted-foreground">
          Klasifikasi akun ke pos laporan diatur melalui{" "}
          <Link
            href="/settings/financial-report-mapping"
            className="font-medium text-primary hover:underline"
          >
            Pemetaan Laporan Keuangan
          </Link>
          . Akun yang belum dipetakan akan ditandai pada setiap laporan agar
          tidak ada saldo yang diam-diam masuk kategori arbitrer.
        </p>
      </div>
    </div>
  );
}
