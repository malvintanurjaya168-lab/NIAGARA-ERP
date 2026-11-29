import { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { writeAuditLog, auditActor } from "@/lib/audit";
import { APP_TIMEZONE } from "@/lib/format";
import {
  buildInvoiceSnapshot,
  canonicalSnapshotJson,
  sha256Hex,
  type InvoiceSnapshot,
} from "./snapshot";
import { renderInvoicePdf } from "./pdf";
import {
  getDefaultInvoiceStorage,
  invoiceStoragePath,
  InvoiceStorageConfigError,
  InvoiceStorageError,
  type InvoiceObjectStorage,
} from "./storage";

// ---------------------------------------------------------------------------
// Invoice document service (Step 13.1)
//
// Flow per request:
//   1. Load the sale scoped to company + cashier visibility (404 otherwise).
//   2. Ensure the logical SaleInvoice exists (allocates INV-YYYYMM-#### once).
//   3. If the latest document version already matches the sale's current
//      status, serve those exact stored bytes — repeat downloads never create
//      a new version.
//   4. Otherwise render a new immutable version: snapshot -> PDF -> SHA-256 ->
//      private storage upload (content-addressed path, never overwritten) ->
//      version row insert. Concurrent creators collide on the unique
//      (invoiceId, version) constraint; the loser re-reads and serves the
//      winner's document.
//
// Generation writes ONLY invoice metadata, storage objects, and audit rows.
// It never touches sales, stock, journals, or tax records.
// ---------------------------------------------------------------------------

export interface InvoiceUser {
  id: string;
  companyId: string;
  fullName: string;
  role: Role;
}

export type InvoiceDocumentResult =
  | {
      ok: true;
      bytes: Uint8Array;
      contentType: "application/pdf";
      filename: string;
      invoiceNumber: string;
      version: number;
      reused: boolean;
      /** True when the served version is not the invoice's latest. */
      historical?: boolean;
    }
  | { ok: false; status: number; error: string };

export type InvoiceVerificationStatus = "VALID" | "MISMATCH" | "UNAVAILABLE";

export interface InvoiceVerificationReport {
  status: InvoiceVerificationStatus;
  invoiceNumber: string;
  version: number;
  /** Version creation timestamp — the document's issue time. */
  issuedAt: string;
  statusSnapshot: string;
  pdfSha256Stored: string;
  pdfSha256Computed: string | null;
  snapshotHash: "MATCH" | "MISMATCH" | "UNKNOWN";
  /** True when the object had to be restored from the verified snapshot. */
  restored: boolean;
  detail: string;
}

export type InvoiceVerificationResult =
  | { ok: true; report: InvoiceVerificationReport }
  | { ok: false; status: number; error: string };

export interface InvoiceDeps {
  storage?: InvoiceObjectStorage;
  now?: Date;
}

function invoicePeriod(now: Date): string {
  // Company timezone (Asia/Jakarta), matching todayKey() conventions.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
  })
    .format(now)
    .replace("-", "");
}

async function allocateInvoiceNumber(
  tx: Prisma.TransactionClient,
  companyId: string,
  period: string,
): Promise<string> {
  // Atomic upsert: ON CONFLICT increments last_number in place. Concurrent
  // allocations serialize on the (company_id, period) unique index, so every
  // caller receives a distinct number. Consumed numbers are never reused.
  const counter = await tx.invoiceNumberCounter.upsert({
    where: { companyId_period: { companyId, period } },
    create: { companyId, period, lastNumber: 1 },
    update: { lastNumber: { increment: 1 } },
  });
  return `INV-${period}-${String(counter.lastNumber).padStart(4, "0")}`;
}

async function ensureSaleInvoice(
  companyId: string,
  saleId: string,
  user: InvoiceUser,
  period: string,
): Promise<{ id: string; invoiceNumber: string }> {
  const existing = await prisma.saleInvoice.findFirst({
    where: { companyId, saleId },
    select: { id: true, invoiceNumber: true },
  });
  if (existing) return existing;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const invoiceNumber = await allocateInvoiceNumber(tx, companyId, period);
        const invoice = await tx.saleInvoice.create({
          data: {
            companyId,
            saleId,
            invoiceNumber,
            createdById: user.id,
          },
          select: { id: true, invoiceNumber: true },
        });
        await writeAuditLog(tx, companyId, auditActor(user), {
          action: "CREATE",
          entityType: "SaleInvoice",
          entityId: invoice.id,
          description: `Invoice ${invoiceNumber} dibuat untuk transaksi ${saleId}.`,
          after: { invoiceNumber, saleId },
        });
        return invoice;
      });
    } catch (error) {
      // Concurrent first-generation: the other request won the
      // (company_id, sale_id) unique race — reuse its invoice identity.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const winner = await prisma.saleInvoice.findFirst({
          where: { companyId, saleId },
          select: { id: true, invoiceNumber: true },
        });
        if (winner) return winner;
      }
      throw error;
    }
  }
  throw new Error("Gagal membuat identitas invoice.");
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export async function getInvoiceDocument(
  user: InvoiceUser & { viewAll: boolean },
  saleId: string,
  sale: Parameters<typeof buildInvoiceSnapshot>[0]["sale"],
  deps: InvoiceDeps = {},
): Promise<InvoiceDocumentResult> {
  const now = deps.now ?? new Date();
  const storage = deps.storage ?? getDefaultInvoiceStorage();
  const status = sale.status === "VOIDED" ? "VOIDED" : "COMPLETED";

  const invoice = await ensureSaleInvoice(
    user.companyId,
    saleId,
    user,
    invoicePeriod(now),
  );

  const latest = await prisma.invoiceDocumentVersion.findFirst({
    where: { invoiceId: invoice.id },
    orderBy: { version: "desc" },
    select: {
      id: true,
      version: true,
      statusSnapshot: true,
      storagePath: true,
      snapshotJson: true,
      snapshotSha256: true,
      pdfSha256: true,
      createdAt: true,
    },
  });

  // Fast path: an up-to-date immutable version already exists — serve the
  // exact stored bytes. Downloads never create versions.
  if (latest && latest.statusSnapshot === status) {
    try {
      const bytes = await storage.get(latest.storagePath);
      await auditDownload(user, invoice.id, latest.version, invoice.invoiceNumber, false);
      return {
        ok: true,
        bytes,
        contentType: "application/pdf",
        filename: `invoice-${invoice.invoiceNumber}-v${latest.version}.pdf`,
        invoiceNumber: invoice.invoiceNumber,
        version: latest.version,
        reused: true,
        historical: false,
      };
    } catch (error) {
      if (error instanceof InvoiceStorageError && error.status === 404) {
        // Stored object missing: attempt a VERIFIED restore from the
        // immutable snapshot. Never silently substitute a different
        // document — hash mismatches return an integrity error instead.
        return restoreMissingVersion(user, invoice, latest, storage);
      }
      throw error;
    }
  }

  const nextVersion = (latest?.version ?? 0) + 1;
  const snapshot = buildInvoiceSnapshot({
    invoiceNumber: invoice.invoiceNumber,
    version: nextVersion,
    issuedAt: now,
    sale,
  });
  const pdfBytes = await renderInvoicePdf(snapshot);
  const snapshotSha = sha256Hex(canonicalSnapshotJson(snapshot));
  const pdfSha = sha256Hex(pdfBytes);
  // Content-addressed path: two racers with different bytes get different
  // objects; identical bytes share a path and the second upload is rejected
  // by x-upsert:false — either way exactly one version row can win.
  const storagePath = `${invoiceStoragePath({
    companyId: user.companyId,
    invoiceNumber: invoice.invoiceNumber,
    version: nextVersion,
  }).replace(/\.pdf$/, "")}-${pdfSha.slice(0, 12)}.pdf`;

  try {
    await storage.put(storagePath, pdfBytes, "application/pdf");
  } catch (error) {
    // A concurrent identical render (same millisecond -> same bytes -> same
    // content-addressed path) or an orphan retry can hit x-upsert:false.
    // Reuse the object only when its bytes hash-match ours.
    if (!(error instanceof InvoiceStorageError) || error.status !== 409) {
      throw error;
    }
    const existing = await storage.get(storagePath).catch(() => null);
    if (!existing || sha256Hex(existing) !== pdfSha) throw error;
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.invoiceDocumentVersion.create({
        data: {
          invoiceId: invoice.id,
          companyId: user.companyId,
          version: nextVersion,
          statusSnapshot: status,
          snapshotJson: JSON.parse(canonicalSnapshotJson(snapshot)),
          snapshotSha256: snapshotSha,
          pdfSha256: pdfSha,
          storagePath,
          generatorVersion: snapshot.generatorVersion,
          createdById: user.id,
        },
        select: { version: true },
      });
      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "GENERATE",
        entityType: "InvoiceDocumentVersion",
        entityId: invoice.id,
        description: `Dokumen invoice ${invoice.invoiceNumber} versi ${row.version} dibuat.`,
        after: {
          invoiceNumber: invoice.invoiceNumber,
          version: row.version,
          statusSnapshot: status,
          pdfSha256: pdfSha,
        },
      });
      return row;
    });

    await auditDownload(user, invoice.id, created.version, invoice.invoiceNumber, true);
    return {
      ok: true,
      bytes: pdfBytes,
      contentType: "application/pdf",
      filename: `invoice-${invoice.invoiceNumber}-v${created.version}.pdf`,
      invoiceNumber: invoice.invoiceNumber,
      version: created.version,
      reused: false,
      historical: false,
    };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // A concurrent request committed the same version first — serve theirs.
    const winner = await prisma.invoiceDocumentVersion.findFirst({
      where: { invoiceId: invoice.id, version: nextVersion },
      select: { version: true, storagePath: true },
    });
    if (winner) {
      const bytes = await storage.get(winner.storagePath);
      await auditDownload(user, invoice.id, winner.version, invoice.invoiceNumber, true);
      return {
        ok: true,
        bytes,
        contentType: "application/pdf",
        filename: `invoice-${invoice.invoiceNumber}-v${winner.version}.pdf`,
        invoiceNumber: invoice.invoiceNumber,
        version: winner.version,
        reused: true,
        historical: false,
      };
    }
    throw error;
  }
}

type InvoiceVersionRow = {
  id: string;
  version: number;
  statusSnapshot: string;
  storagePath: string;
  snapshotJson: unknown;
  snapshotSha256: string;
  pdfSha256: string;
  createdAt: Date;
};

const VERSION_SELECT = {
  id: true,
  version: true,
  statusSnapshot: true,
  storagePath: true,
  snapshotJson: true,
  snapshotSha256: true,
  pdfSha256: true,
  createdAt: true,
} as const;

type RestoreResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; status: number; error: string };

/**
 * Re-renders a version's PDF from its stored snapshotJson and accepts the
 * bytes ONLY when both the snapshot hash and the resulting pdfSha256 match
 * the recorded values — the renderer is deterministic (pinned document
 * dates), so an honest regeneration reproduces the exact original bytes.
 * Any mismatch returns an integrity error; nothing is overwritten and no
 * version row is created or modified. Shared by download and verification.
 */
async function attemptVerifiedRestore(
  invoice: { invoiceNumber: string },
  version: InvoiceVersionRow,
  storage: InvoiceObjectStorage,
): Promise<RestoreResult> {
  const label = `Invoice ${invoice.invoiceNumber} versi ${version.version}`;
  const integrityError = (reason: string): RestoreResult => ({
    ok: false,
    status: 500,
    error: `Integritas ${label} tidak dapat dipulihkan: ${reason}.`,
  });

  let snapshot: InvoiceSnapshot;
  try {
    snapshot = version.snapshotJson as InvoiceSnapshot;
    if (
      !snapshot ||
      typeof snapshot !== "object" ||
      !Array.isArray(snapshot.items) ||
      typeof snapshot.invoiceNumber !== "string"
    ) {
      return integrityError("snapshot tidak valid");
    }
  } catch {
    return integrityError("snapshot tidak dapat dibaca");
  }

  if (sha256Hex(canonicalSnapshotJson(snapshot)) !== version.snapshotSha256) {
    return integrityError("hash snapshot tidak cocok dengan data tersimpan");
  }

  const bytes = await renderInvoicePdf(snapshot);
  if (sha256Hex(bytes) !== version.pdfSha256) {
    return integrityError(
      "PDF hasil render ulang tidak cocok dengan hash tercatat (renderer berubah atau data korup)",
    );
  }

  try {
    await storage.put(version.storagePath, bytes, "application/pdf");
  } catch (error) {
    // A concurrent restore may have won the upload race — accept it only
    // when the stored bytes hash-match this version.
    if (!(error instanceof InvoiceStorageError) || error.status !== 409) {
      throw error;
    }
    const existing = await storage.get(version.storagePath).catch(() => null);
    if (!existing || sha256Hex(existing) !== version.pdfSha256) throw error;
  }

  return { ok: true, bytes };
}

async function restoreMissingVersion(
  user: InvoiceUser,
  invoice: { id: string; invoiceNumber: string },
  version: InvoiceVersionRow,
  storage: InvoiceObjectStorage,
): Promise<InvoiceDocumentResult> {
  const restored = await attemptVerifiedRestore(invoice, version, storage);
  if (!restored.ok) {
    return { ok: false, status: restored.status, error: restored.error };
  }
  await auditDownload(user, invoice.id, version.version, invoice.invoiceNumber, true);
  return {
    ok: true,
    bytes: restored.bytes,
    contentType: "application/pdf",
    filename: `invoice-${invoice.invoiceNumber}-v${version.version}.pdf`,
    invoiceNumber: invoice.invoiceNumber,
    version: version.version,
    reused: true,
    historical: false,
  };
}

/**
 * Downloads one SPECIFIC immutable document version — including superseded
 * (historical) versions — without ever regenerating from live sale data.
 * Missing objects go through the same hash-verified snapshot restore as the
 * current-version path. Callers must already have enforced company scope and
 * cashier visibility (the route resolves the sale source first).
 */
export async function getInvoiceVersionDocument(
  user: InvoiceUser,
  saleId: string,
  versionNumber: number,
  deps: InvoiceDeps = {},
): Promise<InvoiceDocumentResult> {
  const storage = deps.storage ?? getDefaultInvoiceStorage();

  const invoice = await prisma.saleInvoice.findFirst({
    where: { companyId: user.companyId, saleId },
    select: { id: true, invoiceNumber: true },
  });
  if (!invoice) {
    return { ok: false, status: 404, error: "Invoice belum dibuat untuk transaksi ini." };
  }

  const version = (await prisma.invoiceDocumentVersion.findFirst({
    where: { invoiceId: invoice.id, version: versionNumber },
    select: VERSION_SELECT,
  })) as InvoiceVersionRow | null;
  if (!version) {
    return { ok: false, status: 404, error: "Versi dokumen invoice tidak ditemukan." };
  }

  const latest = await prisma.invoiceDocumentVersion.findFirst({
    where: { invoiceId: invoice.id },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  const historical = (latest?.version ?? version.version) !== version.version;

  try {
    const bytes = await storage.get(version.storagePath);
    await auditDownload(user, invoice.id, version.version, invoice.invoiceNumber, true, {
      historical,
    });
    return {
      ok: true,
      bytes,
      contentType: "application/pdf",
      filename: `invoice-${invoice.invoiceNumber}-v${version.version}.pdf`,
      invoiceNumber: invoice.invoiceNumber,
      version: version.version,
      reused: true,
      historical,
    };
  } catch (error) {
    if (error instanceof InvoiceStorageError && error.status === 404) {
      const restored = await attemptVerifiedRestore(invoice, version, storage);
      if (!restored.ok) {
        return { ok: false, status: restored.status, error: restored.error };
      }
      await auditDownload(user, invoice.id, version.version, invoice.invoiceNumber, true, {
        historical,
        restored: true,
      });
      return {
        ok: true,
        bytes: restored.bytes,
        contentType: "application/pdf",
        filename: `invoice-${invoice.invoiceNumber}-v${version.version}.pdf`,
        invoiceNumber: invoice.invoiceNumber,
        version: version.version,
        reused: true,
        historical,
      };
    }
    throw error;
  }
}

/**
 * Verifies one document version against its stored integrity metadata:
 * SHA-256 of the exact stored PDF bytes vs pdfSha256, and the canonical
 * snapshot JSON hash vs snapshotSha256. A missing object may be recovered
 * ONLY through the hash-verified deterministic restore; verification never
 * silently regenerates or overwrites anything. Every explicit call is
 * audited as VERIFY with the outcome and hash prefixes only.
 */
export async function verifyInvoiceDocument(
  user: InvoiceUser,
  saleId: string,
  versionNumber: number | null,
  deps: InvoiceDeps = {},
): Promise<InvoiceVerificationResult> {
  const storage = deps.storage ?? getDefaultInvoiceStorage();

  const invoice = await prisma.saleInvoice.findFirst({
    where: { companyId: user.companyId, saleId },
    select: { id: true, invoiceNumber: true },
  });
  if (!invoice) {
    return { ok: false, status: 404, error: "Invoice belum dibuat untuk transaksi ini." };
  }

  const version = (await prisma.invoiceDocumentVersion.findFirst({
    where: versionNumber
      ? { invoiceId: invoice.id, version: versionNumber }
      : { invoiceId: invoice.id },
    orderBy: versionNumber ? undefined : { version: "desc" },
    select: VERSION_SELECT,
  })) as InvoiceVersionRow | null;
  if (!version) {
    return { ok: false, status: 404, error: "Versi dokumen invoice tidak ditemukan." };
  }

  const finish = async (
    status: InvoiceVerificationStatus,
    fields: {
      bytes?: Uint8Array;
      pdfSha256Computed?: string | null;
      snapshotHash?: InvoiceVerificationReport["snapshotHash"];
      restored?: boolean;
      detail: string;
    },
  ): Promise<InvoiceVerificationResult> => {
    const report: InvoiceVerificationReport = {
      status,
      invoiceNumber: invoice.invoiceNumber,
      version: version.version,
      issuedAt: version.createdAt.toISOString(),
      statusSnapshot: version.statusSnapshot,
      pdfSha256Stored: version.pdfSha256,
      pdfSha256Computed: fields.pdfSha256Computed ?? null,
      snapshotHash: fields.snapshotHash ?? "UNKNOWN",
      restored: fields.restored ?? false,
      detail: fields.detail,
    };
    await prisma.$transaction(async (tx) => {
      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "VERIFY",
        entityType: "InvoiceDocumentVersion",
        entityId: version.id,
        description: `Verifikasi invoice ${invoice.invoiceNumber} versi ${version.version}: ${status}.`,
        metadata: {
          invoiceNumber: invoice.invoiceNumber,
          version: version.version,
          outcome: status,
          pdfSha256Prefix: version.pdfSha256.slice(0, 12),
          restored: report.restored,
        },
      });
    });
    return { ok: true, report };
  };

  let bytes: Uint8Array;
  let restored = false;
  try {
    bytes = await storage.get(version.storagePath);
  } catch (error) {
    if (error instanceof InvoiceStorageError && error.status === 404) {
      const restore = await attemptVerifiedRestore(invoice, version, storage);
      if (!restore.ok) {
        // Integrity failures are MISMATCH; anything else is UNAVAILABLE.
        const status: InvoiceVerificationStatus =
          restore.status === 500 ? "MISMATCH" : "UNAVAILABLE";
        return finish(status, {
          pdfSha256Computed: null,
          snapshotHash: "UNKNOWN",
          detail: restore.error,
        });
      }
      bytes = restore.bytes;
      restored = true;
    } else if (error instanceof InvoiceStorageError) {
      return finish("UNAVAILABLE", {
        detail: `Objek penyimpanan tidak dapat diambil (${error.status}).`,
      });
    } else {
      throw error;
    }
  }

  const pdfSha256Computed = sha256Hex(bytes);
  const pdfOk = pdfSha256Computed === version.pdfSha256;

  let snapshotHash: InvoiceVerificationReport["snapshotHash"] = "UNKNOWN";
  try {
    const snapshot = version.snapshotJson as InvoiceSnapshot;
    if (
      snapshot &&
      typeof snapshot === "object" &&
      Array.isArray(snapshot.items)
    ) {
      snapshotHash =
        sha256Hex(canonicalSnapshotJson(snapshot)) === version.snapshotSha256
          ? "MATCH"
          : "MISMATCH";
    }
  } catch {
    snapshotHash = "MISMATCH";
  }

  const ok = pdfOk && snapshotHash === "MATCH";
  return finish(ok ? "VALID" : "MISMATCH", {
    bytes,
    pdfSha256Computed,
    snapshotHash,
    restored,
    detail: ok
      ? restored
        ? "Hash PDF dan snapshot cocok; objek dipulihkan dari snapshot terverifikasi."
        : "Hash PDF dan snapshot cocok dengan metadata tersimpan."
      : !pdfOk
        ? "Hash PDF tidak cocok dengan pdfSha256 tercatat."
        : "Hash snapshot tidak cocok dengan snapshotSha256 tercatat.",
  });
}

async function auditDownload(
  user: InvoiceUser,
  invoiceId: string,
  version: number,
  invoiceNumber: string,
  generated: boolean,
  extra?: Record<string, unknown>,
) {
  await prisma.$transaction(async (tx) => {
    await writeAuditLog(tx, user.companyId, auditActor(user), {
      action: "DOWNLOAD",
      entityType: "SaleInvoice",
      entityId: invoiceId,
      description: `Invoice ${invoiceNumber} versi ${version} diunduh.`,
      metadata: { version, generated, ...extra },
    });
  });
}

export { InvoiceStorageConfigError };
