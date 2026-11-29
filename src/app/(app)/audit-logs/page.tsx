import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, History } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { AuditFilters } from "./audit-filters";
import { requirePagePermission } from "@/lib/auth-guards";
import {
  getAuditLogActorOptions,
  getAuditLogList,
} from "@/lib/queries/audit-logs";
import { ROLE_LABELS } from "@/lib/roles";
import { resolvePeriod } from "@/lib/periods";
import { formatDateTime } from "@/lib/format";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const metadata: Metadata = { title: "Log Aktivitas" };

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function single(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

const ACTION_TONES: Record<string, string> = {
  CREATE: "bg-emerald-500/10 text-emerald-700 border-emerald-500/20",
  UPDATE: "bg-sky-500/10 text-sky-700 border-sky-500/20",
  DELETE: "bg-rose-500/10 text-rose-700 border-rose-500/20",
  ACTIVATE: "bg-emerald-500/10 text-emerald-700 border-emerald-500/20",
  DEACTIVATE: "bg-amber-500/10 text-amber-700 border-amber-500/20",
  VOID: "bg-rose-500/10 text-rose-700 border-rose-500/20",
  SUBMIT: "bg-violet-500/10 text-violet-700 border-violet-500/20",
  CANCEL: "bg-amber-500/10 text-amber-700 border-amber-500/20",
  RECEIVE: "bg-teal-500/10 text-teal-700 border-teal-500/20",
  COMPLETE: "bg-emerald-500/10 text-emerald-700 border-emerald-500/20",
  POST: "bg-primary/10 text-primary border-primary/20",
  APPROVE: "bg-emerald-500/10 text-emerald-700 border-emerald-500/20",
};

export default async function AuditLogsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requirePagePermission("audit.view");
  const params = await searchParams;

  const q = single(params.q);
  const actor = single(params.actor);
  const action = single(params.action);
  const entityType = single(params.entity);
  const parsedPage = Number.parseInt(single(params.page), 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const range = resolvePeriod({
    preset: single(params.period) || "30d",
    from: single(params.from),
    to: single(params.to),
    fiscalYearStartMonth: user.company.fiscalYearStartMonth,
  });

  const actors = await getAuditLogActorOptions(user.companyId);
  const actorId = actors.some((option) => option.id === actor) ? actor : "";

  const list = await getAuditLogList({
    companyId: user.companyId,
    q: q || undefined,
    actorId: actorId || undefined,
    action: action || undefined,
    entityType: entityType || undefined,
    from: range.from,
    to: range.to,
    page,
  });

  function buildHref(target: number): string {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    if (range.preset !== "30d") query.set("period", range.preset);
    if (range.preset === "custom") {
      query.set("from", range.fromKey);
      query.set("to", range.toKey);
    }
    if (actorId) query.set("actor", actorId);
    if (action) query.set("action", action);
    if (entityType) query.set("entity", entityType);
    if (target > 1) query.set("page", String(target));
    const qs = query.toString();
    return qs ? `/audit-logs?${qs}` : "/audit-logs";
  }

  return (
    <div>
      <PageHeader
        eyebrow="Kepatuhan"
        title="Log Aktivitas"
        description="Jejak audit seluruh aktivitas penting perusahaan. Catatan bersifat permanen dan hanya dapat dilihat."
      />

      <SectionCard title="Aktivitas" description="Riwayat aksi pengguna pada data bisnis.">
        <div className="mb-4">
          <AuditFilters
            q={q}
            period={range.preset}
            from={range.fromKey}
            to={range.toKey}
            actor={actorId}
            action={action}
            entityType={entityType}
            actors={actors}
          />
        </div>

        {list.items.length === 0 ? (
          <EmptyState
            icon={<History className="size-6" />}
            title="Belum ada aktivitas tercatat"
            description="Aktivitas bisnis akan tercatat otomatis saat pengguna melakukan perubahan data."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Waktu</TableHead>
                    <TableHead>Aksi</TableHead>
                    <TableHead>Entitas</TableHead>
                    <TableHead>Keterangan</TableHead>
                    <TableHead>Oleh</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.items.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {formatDateTime(log.createdAt)}
                      </TableCell>
                      <TableCell>
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${ACTION_TONES[log.action] ?? "bg-muted text-muted-foreground border-border"}`}
                        >
                          {log.actionLabel}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="text-[12px] font-medium">
                          {log.entityTypeLabel}
                        </span>
                        {log.entityId ? (
                          <span className="ml-1 font-mono text-[10px] text-muted-foreground">
                            {log.entityId.slice(0, 8)}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="max-w-72 truncate">
                        {log.description}
                      </TableCell>
                      <TableCell>
                        <div className="text-[12px] font-medium">
                          {log.actorName}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {ROLE_LABELS[log.actorRole as keyof typeof ROLE_LABELS] ??
                            log.actorRole}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Link
                          href={`/audit-logs/${log.id}`}
                          aria-label={`Detail ${log.description}`}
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
  );
}
