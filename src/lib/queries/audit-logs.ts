import { Prisma } from "@/generated/prisma/client";
import type { AuditAction } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { PAGE_SIZE } from "@/lib/constants";
import { AUDIT_ACTION_LABELS, AUDIT_ENTITY_LABELS } from "@/lib/constants";

export { AUDIT_ACTION_LABELS, AUDIT_ENTITY_LABELS };

export interface AuditLogListParams {
  companyId: string;
  q?: string;
  actorId?: string;
  action?: string;
  entityType?: string;
  from?: Date;
  to?: Date;
  page?: number;
  pageSize?: number;
}

export interface AuditLogRow {
  id: string;
  createdAt: string;
  action: AuditAction;
  actionLabel: string;
  entityType: string;
  entityTypeLabel: string;
  entityId: string | null;
  description: string;
  actorId: string;
  actorName: string;
  actorRole: string;
}

export interface AuditLogListResult {
  items: AuditLogRow[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
}

const ACTION_VALUES = new Set(Object.keys(AUDIT_ACTION_LABELS));

export async function getAuditLogList({
  companyId,
  q,
  actorId,
  action,
  entityType,
  from,
  to,
  page = 1,
  pageSize = PAGE_SIZE,
}: AuditLogListParams): Promise<AuditLogListResult> {
  const safePage = Math.max(1, Math.floor(page));
  const search = q?.trim();

  const where: Prisma.AuditLogWhereInput = {
    companyId,
    ...(actorId ? { actorId } : {}),
    ...(action && ACTION_VALUES.has(action)
      ? { action: action as AuditAction }
      : {}),
    ...(entityType ? { entityType } : {}),
    ...(search
      ? {
          OR: [
            { description: { contains: search, mode: "insensitive" } },
            { actorName: { contains: search, mode: "insensitive" } },
            { entityType: { contains: search, mode: "insensitive" } },
            { entityId: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
    ...(from || to
      ? {
          createdAt: {
            ...(from ? { gte: from } : {}),
            ...(to ? { lt: to } : {}),
          },
        }
      : {}),
  };

  const [total, logs] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        createdAt: true,
        action: true,
        entityType: true,
        entityId: true,
        description: true,
        actorId: true,
        actorName: true,
        actorRole: true,
      },
    }),
  ]);

  return {
    items: logs.map((log) => ({
      id: log.id,
      createdAt: log.createdAt.toISOString(),
      action: log.action,
      actionLabel: AUDIT_ACTION_LABELS[log.action] ?? log.action,
      entityType: log.entityType,
      entityTypeLabel: AUDIT_ENTITY_LABELS[log.entityType] ?? log.entityType,
      entityId: log.entityId,
      description: log.description,
      actorId: log.actorId,
      actorName: log.actorName,
      actorRole: log.actorRole,
    })),
    total,
    page: safePage,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    pageSize,
  };
}

export interface AuditLogActorOption {
  id: string;
  fullName: string;
}

export async function getAuditLogActorOptions(
  companyId: string,
): Promise<AuditLogActorOption[]> {
  const rows = await prisma.auditLog.findMany({
    where: { companyId },
    select: { actorId: true, actorName: true },
    distinct: ["actorId"],
    orderBy: { actorName: "asc" },
  });
  return rows.map((row) => ({ id: row.actorId, fullName: row.actorName }));
}

export interface AuditLogDetail {
  id: string;
  createdAt: string;
  action: AuditAction;
  actionLabel: string;
  entityType: string;
  entityTypeLabel: string;
  entityId: string | null;
  description: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  beforeState: unknown;
  afterState: unknown;
  metadata: unknown;
}

export async function getAuditLogDetail(
  companyId: string,
  id: string,
): Promise<AuditLogDetail | null> {
  const log = await prisma.auditLog.findFirst({
    where: { id, companyId },
    select: {
      id: true,
      createdAt: true,
      action: true,
      entityType: true,
      entityId: true,
      description: true,
      actorId: true,
      actorName: true,
      actorRole: true,
      beforeState: true,
      afterState: true,
      metadata: true,
    },
  });
  if (!log) return null;

  return {
    id: log.id,
    createdAt: log.createdAt.toISOString(),
    action: log.action,
    actionLabel: AUDIT_ACTION_LABELS[log.action] ?? log.action,
    entityType: log.entityType,
    entityTypeLabel: AUDIT_ENTITY_LABELS[log.entityType] ?? log.entityType,
    entityId: log.entityId,
    description: log.description,
    actorId: log.actorId,
    actorName: log.actorName,
    actorRole: log.actorRole,
    beforeState: log.beforeState,
    afterState: log.afterState,
    metadata: log.metadata,
  };
}
