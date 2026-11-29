import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth-guards";
import { getOpnameSessionDetail } from "@/lib/queries/stock-opname";
import { can } from "@/lib/roles";
import { formatDateTime, formatQuantity } from "@/lib/format";
import { OpnameWorkflow } from "./opname-workflow";

export const metadata: Metadata = { title: "Detail Stock Opname" };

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

export default async function OpnameDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePagePermission("inventory.view");
  const { id } = await params;
  const session = await getOpnameSessionDetail(user.companyId, id, user);
  if (!session) notFound();

  const canCount = can(user.role, "inventory.opname");
  const canPost = can(user.role, "inventory.opname.post");
  const editable =
    canCount && (session.status === "COUNTING" || session.status === "REVIEW");

  return (
    <div>
      <PageHeader
        eyebrow="Audit persediaan"
        title={`Stock Opname ${session.opnameNumber}`}
        description={`${session.warehouse.name} — dibuat oleh ${session.createdBy} pada ${formatDateTime(session.createdAt)}.`}
        actions={
          <div className="flex items-center gap-2">
            <Badge
              variant="outline"
              className={`border px-2.5 py-1 text-[11px] font-medium ${STATUS_TONES[session.status] ?? ""}`}
            >
              {STATUS_LABELS[session.status] ?? session.status}
            </Badge>
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <Link href="/inventory/stock-opname">
                <ArrowLeft className="size-3.5" />
                Kembali
              </Link>
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-4">
        <div className="space-y-4 lg:col-span-3">
          <SectionCard
            title="Rincian Hitungan"
            description={
              editable
                ? "Masukkan jumlah fisik setiap produk. Selisih dihitung otomatis terhadap stok sistem."
                : "Snapshot stok sistem saat penghitungan dimulai dan jumlah fisik yang tercatat."
            }
            contentClassName="space-y-4"
          >
            <OpnameWorkflow
              sessionId={session.id}
              status={session.status}
              editable={editable}
              canCount={canCount}
              canPost={canPost}
              lines={session.lines}
            />
          </SectionCard>
        </div>

        <div className="space-y-4">
          <SectionCard title="Ringkasan" description="Status dan hasil hitungan.">
            <dl className="space-y-2.5 text-[12px]">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Status</dt>
                <dd className="font-medium">
                  {STATUS_LABELS[session.status] ?? session.status}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Total Produk</dt>
                <dd className="font-medium tabular-nums">
                  {session.summary.totalLines}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Terhitung</dt>
                <dd className="font-medium tabular-nums">
                  {session.summary.countedLines}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Produk Berselisih</dt>
                <dd className="font-medium tabular-nums">
                  {session.summary.varianceLines}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Selisih Positif</dt>
                <dd className="font-medium tabular-nums text-emerald-600">
                  +{formatQuantity(session.summary.positiveVariance)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Selisih Negatif</dt>
                <dd className="font-medium tabular-nums text-rose-600">
                  −{formatQuantity(session.summary.negativeVariance)}
                </dd>
              </div>
              {session.countingStartedAt ? (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Mulai Hitung</dt>
                  <dd className="font-medium">
                    {formatDateTime(session.countingStartedAt)}
                  </dd>
                </div>
              ) : null}
              {session.submittedAt ? (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Diajukan</dt>
                  <dd className="font-medium">
                    {formatDateTime(session.submittedAt)}
                  </dd>
                </div>
              ) : null}
              {session.postedAt ? (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Diposting</dt>
                  <dd className="font-medium">
                    {formatDateTime(session.postedAt)}
                    {session.postedBy ? ` oleh ${session.postedBy}` : ""}
                  </dd>
                </div>
              ) : null}
              {session.cancelledAt ? (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Dibatalkan</dt>
                  <dd className="font-medium">
                    {formatDateTime(session.cancelledAt)}
                    {session.cancelledBy ? ` oleh ${session.cancelledBy}` : ""}
                  </dd>
                </div>
              ) : null}
              {session.note ? (
                <div>
                  <dt className="text-muted-foreground">Catatan</dt>
                  <dd className="mt-0.5">{session.note}</dd>
                </div>
              ) : null}
            </dl>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
