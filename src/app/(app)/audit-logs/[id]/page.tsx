import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, History } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { requirePagePermission } from "@/lib/auth-guards";
import { getAuditLogDetail } from "@/lib/queries/audit-logs";
import { ROLE_LABELS } from "@/lib/roles";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Detail Log Aktivitas" };

export const dynamic = "force-dynamic";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Ya" : "Tidak";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function StateTable({ title, state }: { title: string; state: unknown }) {
  if (!isPlainObject(state) || Object.keys(state).length === 0) {
    return (
      <div>
        <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </h3>
        <p className="text-[12px] text-muted-foreground">Tidak ada data.</p>
      </div>
    );
  }

  const entries = Object.entries(state);
  return (
    <div>
      <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      <div className="overflow-hidden rounded-lg border border-border/70">
        <table className="w-full text-[12px]">
          <tbody>
            {entries.map(([key, value]) => (
              <tr key={key} className="border-b border-border/50 last:border-0">
                <td className="w-40 bg-muted/40 px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
                  {key}
                </td>
                <td className="px-3 py-1.5">
                  {Array.isArray(value) ? (
                    <div className="space-y-1">
                      {value.slice(0, 20).map((item, index) => (
                        <div
                          key={index}
                          className="rounded bg-muted/40 px-2 py-1 font-mono text-[11px]"
                        >
                          {JSON.stringify(item)}
                        </div>
                      ))}
                      {value.length > 20 ? (
                        <p className="text-[11px] text-muted-foreground">
                          …dan {value.length - 20} item lainnya
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    formatValue(value)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default async function AuditLogDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePagePermission("audit.view");
  const { id } = await params;
  const log = await getAuditLogDetail(user.companyId, id);
  if (!log) notFound();

  return (
    <div>
      <PageHeader
        eyebrow="Kepatuhan"
        title="Detail Log Aktivitas"
        description={log.description}
        actions={
          <Link
            href="/audit-logs"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" />
            Kembali ke Log
          </Link>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard title="Informasi" className="lg:col-span-1">
          <dl className="space-y-3 text-[12px]">
            <div>
              <dt className="text-muted-foreground">Waktu</dt>
              <dd className="font-medium">{formatDateTime(log.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Aksi</dt>
              <dd className="font-medium">{log.actionLabel}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Entitas</dt>
              <dd className="font-medium">
                {log.entityTypeLabel}
                {log.entityId ? (
                  <span className="ml-1 font-mono text-[11px] text-muted-foreground">
                    {log.entityId}
                  </span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Dilakukan oleh</dt>
              <dd className="font-medium">
                {log.actorName}
                <span className="ml-1 text-muted-foreground">
                  ({ROLE_LABELS[log.actorRole as keyof typeof ROLE_LABELS] ??
                    log.actorRole})
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">ID Catatan</dt>
              <dd className="font-mono text-[11px] text-muted-foreground">
                {log.id}
              </dd>
            </div>
          </dl>
        </SectionCard>

        <div className="space-y-4 lg:col-span-2">
          <SectionCard
            title="Perubahan Data"
            description="Snapshot keadaan sebelum dan sesudah aksi."
          >
            <div className="grid gap-4 md:grid-cols-2">
              <StateTable title="Sebelum" state={log.beforeState} />
              <StateTable title="Sesudah" state={log.afterState} />
            </div>
            {log.metadata ? (
              <div className="mt-4">
                <StateTable title="Metadata" state={log.metadata} />
              </div>
            ) : null}
          </SectionCard>

          <SectionCard title="Catatan" description="Informasi tambahan.">
            <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
              <History className="size-4" />
              Catatan audit bersifat permanen dan tidak dapat diubah atau dihapus.
            </p>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
