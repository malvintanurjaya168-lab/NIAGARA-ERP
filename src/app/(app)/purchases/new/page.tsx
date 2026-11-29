import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { PurchaseForm } from "@/components/purchases/purchase-form";
import { requirePagePermission } from "@/lib/auth-guards";
import {
  getPurchaseProductOptions,
  getPurchaseSupplierOptions,
} from "@/lib/queries/purchases";
import { getWarehouseOptions } from "@/lib/queries/warehouses";

export const metadata: Metadata = { title: "Pembelian Baru" };

export const dynamic = "force-dynamic";

export default async function NewPurchasePage() {
  const user = await requirePagePermission("purchases.manage");

  const [suppliers, warehouses, products] = await Promise.all([
    getPurchaseSupplierOptions(user.companyId),
    getWarehouseOptions(user.companyId, user),
    getPurchaseProductOptions(user.companyId),
  ]);

  return (
    <div>
      <PageHeader
        eyebrow="Operasional"
        title="Pembelian Baru"
        description="Buat draft pesanan pembelian. Stok belum berubah sampai barang diterima."
      />
      <PurchaseForm
        suppliers={suppliers}
        warehouses={warehouses}
        products={products}
      />
    </div>
  );
}
