import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { PurchaseForm } from "@/components/purchases/purchase-form";
import { requirePagePermission } from "@/lib/auth-guards";
import {
  getPurchaseDetail,
  getPurchaseProductOptions,
  getPurchaseSupplierOptions,
} from "@/lib/queries/purchases";
import { getWarehouseOptions } from "@/lib/queries/warehouses";

export const metadata: Metadata = { title: "Ubah Draft Pembelian" };

export const dynamic = "force-dynamic";

export default async function EditPurchasePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePagePermission("purchases.manage");
  const { id } = await params;
  const purchase = await getPurchaseDetail(user.companyId, id);

  if (!purchase) notFound();
  if (purchase.status !== "DRAFT") {
    redirect(`/purchases/${purchase.id}`);
  }

  const [suppliers, warehouses, products] = await Promise.all([
    getPurchaseSupplierOptions(user.companyId),
    getWarehouseOptions(user.companyId, user),
    getPurchaseProductOptions(user.companyId),
  ]);

  return (
    <div>
      <PageHeader
        eyebrow="Operasional"
        title={`Ubah ${purchase.purchaseNumber}`}
        description="Perbarui draft pesanan. Perubahan hanya berlaku sebelum pesanan dikirim."
      />
      <PurchaseForm
        suppliers={suppliers}
        warehouses={warehouses}
        products={products}
        initial={{
          purchaseId: purchase.id,
          supplierId: purchase.supplier.id,
          warehouseId: purchase.warehouse.id,
          note: purchase.note ?? "",
          expectedAt: purchase.expectedAt
            ? purchase.expectedAt.slice(0, 10)
            : "",
          items: purchase.items.map((item) => ({
            productId: item.productId,
            quantity: item.enteredQuantity,
            unitLabel: item.unitSnapshot,
            purchasePrice: item.purchasePrice,
          })),
        }}
      />
    </div>
  );
}
