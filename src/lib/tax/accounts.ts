import type { Prisma } from "@/generated/prisma/client";
import { ActionError } from "@/lib/errors";
import type { TaxRuleRow } from "@/lib/tax/engine";

type Tx = Prisma.TransactionClient;

export const TAX_MAPPING_PURPOSES = [
  "OUTPUT_VAT",
  "INPUT_VAT",
  "PPH_FINAL_EXPENSE",
  "PPH_FINAL_PAYABLE",
  "PPH21_EXPENSE",
  "PPH21_PAYABLE",
  "PPH21_NET_PAYABLE",
  "PPH23_PAYABLE",
] as const;
export type TaxMappingPurpose = (typeof TAX_MAPPING_PURPOSES)[number];

export const TAX_MAPPING_LABELS: Record<TaxMappingPurpose, string> = {
  OUTPUT_VAT: "PPN Keluaran",
  INPUT_VAT: "PPN Masukan",
  PPH_FINAL_EXPENSE: "Beban PPh Final",
  PPH_FINAL_PAYABLE: "Utang PPh Final",
  PPH21_EXPENSE: "Beban Gaji",
  PPH21_PAYABLE: "Utang PPh 21",
  PPH21_NET_PAYABLE: "Utang Gaji Bersih",
  PPH23_PAYABLE: "Utang PPh 23",
};

/** Expected AccountType per tax mapping purpose — enforced at write time. */
export const TAX_MAPPING_ACCOUNT_TYPE: Record<TaxMappingPurpose, string> = {
  OUTPUT_VAT: "LIABILITY",
  INPUT_VAT: "ASSET",
  PPH_FINAL_EXPENSE: "EXPENSE",
  PPH_FINAL_PAYABLE: "LIABILITY",
  PPH21_EXPENSE: "EXPENSE",
  PPH21_PAYABLE: "LIABILITY",
  PPH21_NET_PAYABLE: "LIABILITY",
  PPH23_PAYABLE: "LIABILITY",
};

export async function getTaxAccountMappings(
  tx: Tx,
  companyId: string,
): Promise<Map<string, string>> {
  const rows = await tx.taxAccountMapping.findMany({
    where: { companyId },
    select: { purpose: true, accountId: true },
  });
  return new Map(rows.map((r) => [r.purpose, r.accountId]));
}

/** Resolves a required tax mapping; fails closed like requireMappedAccountId. */
export async function requireTaxAccount(
  tx: Tx,
  companyId: string,
  purpose: TaxMappingPurpose,
): Promise<string> {
  const mappings = await getTaxAccountMappings(tx, companyId);
  const accountId = mappings.get(purpose);
  if (!accountId) {
    throw new ActionError(
      `Pemetaan akun pajak "${TAX_MAPPING_LABELS[purpose]}" belum diatur. Atur di Pengaturan > Pajak.`,
      "BUSINESS",
    );
  }
  return accountId;
}

/** Loads the global statutory rule registry (reference data). */
export async function getTaxRules(tx: Tx): Promise<TaxRuleRow[]> {
  const rows = await tx.taxRule.findMany({
    where: { isActive: true },
    select: {
      ruleKey: true, version: true, taxType: true, objectKey: true,
      rate: true, dppMethod: true, dppFactor: true, formula: true,
      effectiveFrom: true, effectiveTo: true,
    },
  });
  return rows;
}
