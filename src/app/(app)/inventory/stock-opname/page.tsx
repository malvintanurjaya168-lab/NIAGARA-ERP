import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, ClipboardList } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CreateOpnameForm } from "./create-opname-form";
import { requirePagePermission } from "@/lib/auth-guards";
import {
  getActiveWarehouseOptions,
  getOpnameSessions,
} from "@/lib/queries/stock-opname";
import { can } from "@/lib/roles";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Stock Opname" };

export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  COUNTING: "Penghitungan",
  REVIEW: "Review",
  POSTED: "Diposting",
  CANCELLED: "Dibatalkan",
};

const STATUS_TONES: Record<string, string> = {
  DRAFT: "bg-muted text-muted-foreground border-border",
  COUNTING: "bg-sky-500/10 text-sky-700 border-sky-500/20",
  REVIEW: "bg-violet-500/10 text-violet-700 border-violet-500/20",
  POSTED: "bg-emerald-500/10 text-emerald-700 border-emerald-500/20",
  CANCELLED: "bg-rose-500/10 text-rose-700 border-rose-500/20",
};

type SearchParams = Record<string, string | string[] | undefined>;

function single(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export default async function StockOpnamePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requirePagePermission("inventory.view");
  const params = await searchParams;
  const parsedPage = Number.parseInt(single(params.page), 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const canManage = can(user.role, "inventory.opname");
  const [list, warehouses] = await Promise.all([
    getOpnameSessions(user.companyId, page, user),
    canManage ? getActiveWarehouseOptions(user.companyId, user) : Promise.resolve([]),
  ]);

  function buildHref(target: number): string {
    return target > 1
      ? `/inventory/stock-opname?page=${target}`
      : "/inventory/stock-opname";
  }

  return (
    <div>
      <PageHeader
        eyebrow="Audit persediaan"
        title="Stock Opname"
        description="Penghitungan fisik stok per gudang: DRAFT → COUNTING → REVIEW → POSTED. Gudang terkunci terhadap mutasi stok selama penghitungan."
      />

      <div className="grid gap-4 lg:grid-cols-3">
        {canManage ? (
          <SectionCard
            title="Sesi Baru"
            description="Buat sesi opname untuk satu gudang. Stok belum berubah."
            className="lg:col-span-1"
          >
            <CreateOpnameForm warehouses={warehouses} />
          </SectionCard>
        ) : null}

        <SectionCard
          title="Sesi Opname"
          description={`${list.total} sesi ditemukan.`}
          className={canManage ? "lg:col-span-2" : undefined}
          contentClassName="space-y-4"
        >
          {list.items.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="size-6" />}
              title="Belum ada sesi stock opname"
              description="Buat sesi pertama untuk mulai menghitung stok fisik sebuah gudang."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nomor</TableHead>
                      <TableHead>Gudang</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Produk</TableHead>
                      <TableHead className="text-right">Terhitung</TableHead>
                      <TableHead className="text-right">Selisih</TableHead>
                      <TableHead>Dibuat</TableHead>
                      <TableHead className="w-10" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {list.items.map((session) => (
                      <TableRow key={session.id}>
                        <TableCell className="font-mono text-[11.5px] font-medium">
                          {session.opnameNumber}
                        </TableCell>
                        <TableCell className="text-[12px]">
                          {session.warehouse.name}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={`border text-[9px] font-medium ${STATUS_TONES[session.status] ?? ""}`}
                          >
                            {STATUS_LABELS[session.status] ?? session.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right text-[11.5px] tabular-nums">
                          {session.lineCount}
                        </TableCell>
                        <TableCell className="text-right text-[11.5px] tabular-nums">
                          {session.countedCount}
                        </TableCell>
                        <TableCell
                          className={`text-right text-[11.5px] tabular-nums ${
                            session.varianceCount > 0
                              ? "font-medium text-amber-600"
                              : "text-muted-foreground"
                          }`}
                        >
                          {session.varianceCount > 0
                            ? `${session.varianceCount} produk`
                            : "0"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-[11px] text-muted-foreground">
                          <div>{formatDateTime(session.createdAt)}</div>
                          <div className="text-[10px]">{session.createdBy}</div>
                        </TableCell>
                        <TableCell>
                          <Link
                            href={`/inventory/stock-opname/${session.id}`}
                            aria-label={`Detail ${session.opnameNumber}`}
                          >
                            <ChevronRight className="size-4 text-muted-foreground" />
                          </Link>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <Pagination
                page={list.page}
                pageCount={list.pageCount}
                total={list.total}
                pageSize={list.pageSize}
                buildHref={buildHref}
              />
            </>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
