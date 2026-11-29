import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { PaymentForm } from "@/components/supplier-payments/payment-form";
import { requirePagePermission } from "@/lib/auth-guards";
import {
  getEligibleReceipts,
  getSupplierOptions,
  getSupplierPaymentDetail,
} from "@/lib/queries/supplier-payments";
import { PPH23_OBJECTS, PPH23_OBJECT_LABELS } from "@/lib/tax/engine";

const PPH23_OBJECT_OPTIONS = PPH23_OBJECTS.map((value) => ({
  value,
  label: PPH23_OBJECT_LABELS[value],
}));

export const metadata: Metadata = { title: "Ubah Pembayaran Supplier" };

export const dynamic = "force-dynamic";

export default async function EditSupplierPaymentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requirePagePermission("supplierPayments.manage");

  const payment = await getSupplierPaymentDetail(user.companyId, id);
  if (!payment || payment.status !== "DRAFT") notFound();

  const [suppliers, receipts] = await Promise.all([
    getSupplierOptions(user.companyId),
    getEligibleReceipts(user.companyId, payment.supplier.id),
  ]);

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        eyebrow="Keuangan"
        title={`Ubah ${payment.paymentNumber}`}
        description="Perbarui draft pembayaran sebelum diposting."
      />
      <PaymentForm
        suppliers={suppliers}
        receipts={receipts}
        supplierId={payment.supplier.id}
        initial={{
          paymentId: payment.id,
          supplierId: payment.supplier.id,
          paymentDate: payment.paymentDate,
          paymentMethod: payment.paymentMethod,
          reference: payment.reference ?? "",
          memo: payment.memo ?? "",
          allocations: payment.allocations.map((row) => ({
            receiptId: row.receiptId,
            amount: row.amount,
          })),
          pph23ObjectKey: payment.pph23ObjectKey,
        }}
        pph23Objects={PPH23_OBJECT_OPTIONS}
      />
    </div>
  );
}
