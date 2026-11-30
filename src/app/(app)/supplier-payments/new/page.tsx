import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { PaymentForm } from "@/components/supplier-payments/payment-form";
import { requirePagePermission } from "@/lib/auth-guards";
import {
  getEligibleReceipts,
  getSupplierOptions,
} from "@/lib/queries/supplier-payments";
import { PPH23_OBJECTS, PPH23_OBJECT_LABELS } from "@/lib/tax/engine";

const PPH23_OBJECT_OPTIONS = PPH23_OBJECTS.map((value) => ({
  value,
  label: PPH23_OBJECT_LABELS[value],
}));

export const metadata: Metadata = { title: "Pembayaran Supplier Baru" };

export const dynamic = "force-dynamic";

export default async function NewSupplierPaymentPage({
  searchParams,
}: {
  searchParams: Promise<{ supplier?: string }>;
}) {
  const user = await requirePagePermission("supplierPayments.manage");
  const { supplier } = await searchParams;

  const [suppliers, receipts] = await Promise.all([
    getSupplierOptions(user.companyId),
    supplier ? getEligibleReceipts(user.companyId, supplier) : Promise.resolve([]),
  ]);

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        eyebrow="Keuangan"
        title="Pembayaran Supplier Baru"
        description="Alokasikan pembayaran ke satu atau lebih penerimaan dari pemasok yang sama."
      />
      <PaymentForm
        suppliers={suppliers}
        receipts={receipts}
        supplierId={supplier ?? ""}
        pph23Objects={PPH23_OBJECT_OPTIONS}
      />
    </div>
  );
}
