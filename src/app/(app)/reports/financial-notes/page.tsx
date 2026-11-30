import type { Metadata } from "next";
import { AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { CalkEditor } from "./calk-editor";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import {
  getCalkDisclosures,
  getFinancialNotes,
} from "@/lib/queries/financial-statements";
import { CALK_SECTIONS } from "@/lib/financial-statements";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Catatan atas Laporan Keuangan" };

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

export default async function FinancialNotesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requirePagePermission("reports.accounting.view");
  const params = await searchParams;
  const asOf = parseDay(single(params.date)) ?? new Date();

  const [disclosures, notes] = await Promise.all([
    getCalkDisclosures(user.companyId, asOf),
    getFinancialNotes(user.companyId),
  ]);

  const canManage = can(user.role, "financialNotes.manage");

  return (
    <div>
      <PageHeader
        eyebrow="Laporan Keuangan"
        title="Catatan atas Laporan Keuangan"
        description={`CALK SAK EMKM per ${formatDate(asOf.toISOString().slice(0, 10))}. Rincian akun dihasilkan dari jurnal yang diposting; narasi dapat dikelola oleh OWNER/FINANCE.`}
      />

      <div className="mb-4 flex items-start gap-2 rounded-xl border border-border bg-muted/40 px-4 py-3">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <p className="text-[12px] text-muted-foreground">
          Bagian tanpa akun terpetakan ditandai &ldquo;belum ada data&rdquo;
          daripada mengarang nilai. Pastikan pemetaan akun lengkap di{" "}
          <a
            href="/settings/financial-report-mapping"
            className="font-medium text-primary hover:underline"
          >
            Pemetaan Laporan
          </a>
          .
        </p>
      </div>

      <SectionCard title="Catatan Laporan Keuangan">
        <CalkEditor
          sections={[...CALK_SECTIONS]}
          disclosures={Object.fromEntries(
            Object.entries(disclosures).map(([k, d]) => [
              k,
              {
                sectionKey: d.sectionKey,
                balances: d.balances,
                total: d.total,
                unavailable: d.unavailable,
              },
            ]),
          )}
          notes={notes.map((n) => ({
            sectionKey: n.sectionKey,
            title: n.title,
            content: n.content,
            updatedAt: n.updatedAt.toISOString(),
            updatedByName: n.updatedBy?.fullName ?? null,
          }))}
          canManage={canManage}
        />
      </SectionCard>
    </div>
  );
}
