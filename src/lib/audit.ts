import { Prisma } from "@/generated/prisma/client";
import type { AuditAction, Role } from "@/generated/prisma/enums";

type Tx = Prisma.TransactionClient;

/**
 * Append-only audit trail writer.
 *
 * Every call MUST run inside the same database transaction as the business
 * mutation it describes — if the audit insert fails, the mutation rolls back
 * with it. Never call this outside a transaction for a mutation that requires
 * an audit record.
 */

export interface AuditActor {
  id: string;
  fullName: string;
  role: Role;
}

export interface AuditLogEntry {
  action: AuditAction;
  /** Entity family, e.g. "Sale", "Product", "AccountMapping". */
  entityType: string;
  /** Entity primary key; free-form string to support composite keys. */
  entityId?: string | null;
  /** Human-readable Indonesian description shown in the UI. */
  description: string;
  /** Sanitized snapshot of relevant fields BEFORE the mutation. */
  before?: unknown;
  /** Sanitized snapshot of relevant fields AFTER the mutation. */
  after?: unknown;
  /** Extra safe context (ids, numbers, flags). Never secrets. */
  metadata?: Record<string, unknown>;
}

// Keys that must never reach the audit log, matched case-insensitively
// against every object key at any depth.
const SENSITIVE_KEY =
  /pass(word|wd|hash)?|token|secret|api[-_]?key|credential|session|hash|salt/i;

const MAX_SNAPSHOT_CHARS = 16_000;

function sanitizeValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (value instanceof Prisma.Decimal) return Number(value.toString());
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  if (typeof value !== "object") return value;
  if (depth > 6) return "[nested]";
  if (Array.isArray(value)) {
    return value.slice(0, 100).map((item) => sanitizeValue(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY.test(key)) continue;
    const cleaned = sanitizeValue(entry, depth + 1);
    if (cleaned !== undefined) out[key] = cleaned;
  }
  return out;
}

/** Converts an arbitrary snapshot into a JSON-safe, secret-free value. */
export function sanitizeAuditSnapshot(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  const cleaned = sanitizeValue(value, 0);
  try {
    const serialized = JSON.stringify(cleaned);
    if (serialized.length > MAX_SNAPSHOT_CHARS) {
      return { truncated: true, preview: serialized.slice(0, MAX_SNAPSHOT_CHARS) };
    }
    return cleaned as Prisma.InputJsonValue;
  } catch {
    return { unserializable: true };
  }
}

/**
 * Inserts one audit row. Must be awaited inside the caller's transaction so
 * the record commits or rolls back atomically with the business mutation.
 */
export async function writeAuditLog(
  tx: Tx,
  companyId: string,
  actor: AuditActor,
  entry: AuditLogEntry,
): Promise<void> {
  await tx.auditLog.create({
    data: {
      companyId,
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      description: entry.description,
      beforeState: sanitizeAuditSnapshot(entry.before),
      afterState: sanitizeAuditSnapshot(entry.after),
      metadata: sanitizeAuditSnapshot(entry.metadata),
    },
  });
}

/** Convenience adapter: extracts the actor snapshot from a session user. */
export function auditActor(user: {
  id: string;
  fullName: string;
  role: Role;
}): AuditActor {
  return { id: user.id, fullName: user.fullName, role: user.role };
}
