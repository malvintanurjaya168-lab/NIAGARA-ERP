import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { PosTerminal } from "@/components/pos/pos-terminal";
import { requirePagePermission } from "@/lib/auth-guards";
import { getPosCatalog, getPosCustomers, getPosWarehouses } from "@/lib/queries/pos";

export const metadata: Metadata = { title: "Kasir" };

export const dynamic = "force-dynamic";

export default async function PosPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePagePermission("pos.use");
  const params = await searchParams;
  const requested = Array.isArray(params.gudang) ? params.gudang[0] : params.gudang;

  const warehouses = await getPosWarehouses(user.companyId, user);
  const selected =
    warehouses.find((warehouse) => warehouse.id === requested) ??
    warehouses.find((warehouse) => warehouse.isDefault) ??
    warehouses[0];

  const [products, customers] = await Promise.all([
    selected ? getPosCatalog(user.companyId, selected.id, user) : Promise.resolve([]),
    getPosCustomers(user.companyId),
  ]);

  return (
    <div>
      <PageHeader
        eyebrow="Point of Sale"
        title="Kasir"
        description="Pilih produk, atur jumlah, lalu proses pembayaran. Harga dan stok selalu mengikuti data terbaru."
      />
      <PosTerminal
        products={products}
        warehouses={warehouses}
        customers={customers}
        selectedWarehouseId={selected?.id ?? ""}
      />
    </div>
  );
}
