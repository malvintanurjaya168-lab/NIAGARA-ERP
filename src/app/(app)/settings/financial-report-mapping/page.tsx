import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { MappingEditor } from "./mapping-editor";
import { requirePagePermission } from "@/lib/auth-guards";
import { prisma } from "@/lib/prisma";
import { getStatementMappings } from "@/lib/queries/financial-statements";
import { STATEMENT_LINES } from "@/lib/financial-statements";
import { ACCOUNT_TYPE_LABELS } from "@/lib/constants";

export const metadata: Metadata = { title: "Pemetaan Laporan Keuangan" };

export const dynamic = "force-dynamic";

export default async function FinancialReportMappingPage() {
  const user = await requirePagePermission("financialMapping.manage");

  const [accounts, mappings] = await Promise.all([
    prisma.account.findMany({
      where: { companyId: user.companyId },
      orderBy: [{ type: "asc" }, { code: "asc" }],
      select: { id: true, code: true, name: true, type: true, isActive: true },
    }),
    getStatementMappings(user.companyId),
  ]);

  const mappingByAccount = new Map(mappings.map((m) => [m.accountId, m.statementLine]));

  const unmapped = accounts.filter((a) => !mappingByAccount.has(a.id));
  const mappedInactive = accounts.filter(
    (a) => !a.isActive && mappingByAccount.has(a.id),
  );

  return (
    <div>
      <PageHeader
        eyebrow="Pengaturan"
        title="Pemetaan Laporan Keuangan"
        description="Tetapkan setiap akun COA ke pos Laporan Posisi Keuangan atau Laporan Laba Rugi SAK EMKM. Akun yang belum dipetakan tidak akan muncul pada laporan."
      />

      <SectionCard
        title="Pemetaan akun"
        description={`${accounts.length} akun · ${mappings.length} terpetakan · ${unmapped.length} belum dipetakan${mappedInactive.length > 0 ? ` · ${mappedInactive.length} akun nonaktif terpetakan` : ""}.`}
      >
        <MappingEditor
          accounts={accounts.map((a) => ({
            id: a.id,
            code: a.code,
            name: a.name,
            type: a.type,
            isActive: a.isActive,
          }))}
          initialMappings={Object.fromEntries(mappingByAccount)}
          statementLines={STATEMENT_LINES.map((l) => ({
            key: l.key,
            label: l.label,
            section: l.section,
          }))}
        />
      </SectionCard>

      <div className="mt-4 rounded-xl border border-border bg-muted/40 px-4 py-3 text-[12px] text-muted-foreground">
        <p className="font-semibold text-foreground">Catatan:</p>
        <ul className="mt-1 list-inside list-disc space-y-0.5">
          <li>
            Setiap akun hanya dapat dipetakan ke satu pos laporan yang
            kompatibel dengan tipe akunnya (
            {Object.values(ACCOUNT_TYPE_LABELS).join(", ").toLowerCase()}).
          </li>
          <li>
            Akun nonaktif yang sudah terpetakan dipertahankan agar saldo
            historis tetap tersaji dengan benar.
          </li>
          <li>
            Tidak ada klasifikasi otomatis berdasarkan nama akun — semua
            pemetaan ditentukan secara eksplisit oleh OWNER.
          </li>
        </ul>
      </div>
    </div>
  );
}
