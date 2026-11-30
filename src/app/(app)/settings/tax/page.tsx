import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { requirePagePermission } from "@/lib/auth-guards";
import { getTaxSettingsData } from "@/lib/queries/tax";
import { TaxProfileForm, TaxMappingForm } from "./tax-settings-forms";
import { TAX_MAPPING_LABELS, TAX_MAPPING_PURPOSES, TAX_MAPPING_ACCOUNT_TYPE } from "@/lib/tax/accounts";

export const metadata: Metadata = { title: "Pengaturan Pajak" };
export const dynamic = "force-dynamic";

export default async function TaxSettingsPage() {
  const user = await requirePagePermission("tax.view");
  const { profile, mappings, accounts } = await getTaxSettingsData(user.companyId);
  const canConfigure = user.role === "OWNER";

  const mappingByPurpose = new Map(mappings.map((m) => [m.purpose, m.accountId]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pengaturan Pajak"
        description="Profil wajib pajak perusahaan dan pemetaan akun pajak. Perubahan di sini tidak mengubah perhitungan historis."
      />

      <SectionCard title="Profil Pajak Perusahaan">
        {canConfigure ? (
          <TaxProfileForm profile={profile} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Hanya OWNER yang dapat mengubah profil pajak.
          </p>
        )}
      </SectionCard>

      <SectionCard title="Pemetaan Akun Pajak">
        <p className="mb-4 text-sm text-muted-foreground">
          Setiap akun harus aktif, dapat diposting, dan bertipe yang sesuai.
        </p>
        <div className="space-y-4">
          {TAX_MAPPING_PURPOSES.map((purpose) => (
            <TaxMappingForm
              key={purpose}
              purpose={purpose}
              label={`${TAX_MAPPING_LABELS[purpose]} — wajib akun ${TAX_MAPPING_ACCOUNT_TYPE[purpose]}`}
              accountId={mappingByPurpose.get(purpose) ?? ""}
              accounts={accounts.filter(
                (a) => a.type === TAX_MAPPING_ACCOUNT_TYPE[purpose],
              )}
              disabled={!canConfigure}
            />
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
