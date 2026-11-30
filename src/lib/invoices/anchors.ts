import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAuditLog, auditActor } from "@/lib/audit";
import { can } from "@/lib/roles";
import { getInvoiceSaleSource } from "./queries";
import { verifyInvoiceDocument, type InvoiceDeps, type InvoiceUser } from "./service";
import {
  getOffchainRegistryProvider,
  OFFCHAIN_REGISTRY_CHAIN_ID,
  OFFCHAIN_REGISTRY_PROVIDER,
} from "./anchor-providers";

// ---------------------------------------------------------------------------
// Off-chain document anchor registry (Step 13.3A).
//
// Registers the VERIFIED pdfSha256 of an immutable invoice document version
// into NIAGARA's own off-chain registry (provider OFFCHAIN_REGISTRY). This is
// NOT a blockchain anchor: no wallet, no network, no third-party timestamp —
// CONFIRMED means "recorded in the registry table", nothing more.
//
// Guarantees:
//   - Only documents whose stored PDF + snapshot hashes verify as VALID are
//     registered; MISMATCH/UNAVAILABLE are rejected.
//   - payloadHash is always the version's recorded pdfSha256 — never a
//     client-supplied value.
//   - One registry row per (company, document version) via unique constraint;
//     identical retries return the existing row, conflicting payloads are
//     refused, and concurrent losers re-read the winner's row.
//   - Registration writes ONLY the document_anchors row + audit log. It never
//     touches sales, invoices, versions, journals, tax, stock, or payments.
// ---------------------------------------------------------------------------

export interface AnchorUser extends InvoiceUser {
  viewAll: boolean;
}

export interface DocumentAnchorRecord {
  id: string;
  companyId: string;
  documentVersionId: string;
  status: string;
  provider: string;
  chainId: string;
  payloadHash: string;
  anchorTxHash: string | null;
  anchoredAt: Date | null;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
}

export type RegisterAnchorResult =
  | { ok: true; anchor: DocumentAnchorRecord; created: boolean }
  | { ok: false; status: number; error: string };

const ANCHOR_SELECT = {
  id: true,
  companyId: true,
  documentVersionId: true,
  status: true,
  provider: true,
  chainId: true,
  payloadHash: true,
  anchorTxHash: true,
  anchoredAt: true,
  attempts: true,
  lastError: true,
  createdAt: true,
} as const;

function toRecord(row: {
  id: string;
  companyId: string;
  documentVersionId: string;
  status: string;
  provider: string;
  chainId: string;
  payloadHash: string;
  anchorTxHash: string | null;
  anchoredAt: Date | null;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
}): DocumentAnchorRecord {
  return { ...row };
}

/** True when an existing registry row is consistent with this version. */
function anchorMatchesVersion(
  anchor: { provider: string; chainId: string; payloadHash: string },
  version: { pdfSha256: string },
): boolean {
  return (
    anchor.provider === OFFCHAIN_REGISTRY_PROVIDER &&
    anchor.chainId === OFFCHAIN_REGISTRY_CHAIN_ID &&
    anchor.payloadHash === version.pdfSha256
  );
}

const ANCHOR_CONFLICT =
  "Catatan registri yang sudah ada tidak konsisten dengan versi dokumen ini.";

/**
 * Registers the verified pdfSha256 of one invoice document version into the
 * off-chain registry. `versionNumber` null selects the latest version.
 * Idempotent: an identical retry returns the existing record (created=false)
 * without new writes; a conflicting existing record is refused.
 */
export async function registerDocumentAnchor(
  user: AnchorUser,
  saleId: string,
  versionNumber: number | null,
  deps: InvoiceDeps = {},
): Promise<RegisterAnchorResult> {
  if (!can(user.role, "sales.invoice")) {
    return { ok: false, status: 403, error: "Anda tidak memiliki izin invoice." };
  }

  // Company + cashier scoping — identical rules to invoice downloads.
  const sale = await getInvoiceSaleSource(user.companyId, saleId, {
    userId: user.id,
    viewAll: user.viewAll,
  });
  if (!sale) {
    return { ok: false, status: 404, error: "Transaksi tidak ditemukan." };
  }

  const invoice = await prisma.saleInvoice.findFirst({
    where: { companyId: user.companyId, saleId },
    select: { id: true, invoiceNumber: true },
  });
  if (!invoice) {
    return { ok: false, status: 404, error: "Invoice belum dibuat untuk transaksi ini." };
  }

  const version = await prisma.invoiceDocumentVersion.findFirst({
    where: versionNumber
      ? { invoiceId: invoice.id, version: versionNumber }
      : { invoiceId: invoice.id },
    orderBy: versionNumber ? undefined : { version: "desc" },
    select: {
      id: true,
      version: true,
      pdfSha256: true,
      statusSnapshot: true,
    },
  });
  if (!version) {
    return { ok: false, status: 404, error: "Versi dokumen invoice tidak ditemukan." };
  }

  // Idempotent fast path: an existing consistent record is returned as-is.
  const existing = (await prisma.documentAnchor.findFirst({
    where: { companyId: user.companyId, documentVersionId: version.id },
    select: ANCHOR_SELECT,
  })) as DocumentAnchorRecord | null;
  if (existing) {
    if (!anchorMatchesVersion(existing, version)) {
      return { ok: false, status: 409, error: ANCHOR_CONFLICT };
    }
    return { ok: true, anchor: existing, created: false };
  }

  // The document must verify as VALID before its hash may be registered.
  const verification = await verifyInvoiceDocument(user, saleId, version.version, deps);
  if (!verification.ok) {
    return { ok: false, status: verification.status, error: verification.error };
  }
  if (verification.report.status !== "VALID") {
    const httpStatus =
      verification.report.status === "MISMATCH" ? 409 : 503;
    return {
      ok: false,
      status: httpStatus,
      error: `Dokumen tidak dapat diverifikasi (${verification.report.status}) — registrasi dibatalkan.`,
    };
  }
  // VALID guarantees stored == computed; the recorded hash is authoritative.
  const payloadHash = version.pdfSha256;
  if (verification.report.pdfSha256Stored !== payloadHash) {
    return { ok: false, status: 409, error: ANCHOR_CONFLICT };
  }

  const provider = getOffchainRegistryProvider(
    deps.now ? () => deps.now! : undefined,
  );
  const registration = await provider.register(payloadHash);

  try {
    const anchor = await prisma.$transaction(async (tx) => {
      const row = await tx.documentAnchor.create({
        data: {
          companyId: user.companyId,
          documentVersionId: version.id,
          status: registration.status,
          provider: provider.provider,
          chainId: registration.chainId,
          payloadHash,
          anchorTxHash: registration.anchorTxHash,
          anchoredAt: registration.anchoredAt,
          attempts: 1,
        },
        select: ANCHOR_SELECT,
      });
      await writeAuditLog(tx, user.companyId, auditActor(user), {
        action: "ANCHOR",
        entityType: "DocumentAnchor",
        entityId: row.id,
        description: `Hash invoice ${invoice.invoiceNumber} versi ${version.version} didaftarkan ke registry off-chain.`,
        metadata: {
          invoiceNumber: invoice.invoiceNumber,
          version: version.version,
          documentVersionId: version.id,
          provider: provider.provider,
          chainId: registration.chainId,
          payloadHashPrefix: payloadHash.slice(0, 12),
          outcome: registration.status,
        },
      });
      return toRecord(row as never);
    });
    return { ok: true, anchor, created: true };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      // Concurrent registration won the unique race — return its record.
      const winner = (await prisma.documentAnchor.findFirst({
        where: { companyId: user.companyId, documentVersionId: version.id },
        select: ANCHOR_SELECT,
      })) as DocumentAnchorRecord | null;
      if (winner) {
        if (!anchorMatchesVersion(winner, version)) {
          return { ok: false, status: 409, error: ANCHOR_CONFLICT };
        }
        return { ok: true, anchor: winner, created: false };
      }
    }
    throw error;
  }
}

/** Registry record for one version (null versionNumber = latest). */
export async function getDocumentAnchorForVersion(
  companyId: string,
  saleId: string,
  versionNumber: number | null,
): Promise<DocumentAnchorRecord | null> {
  const invoice = await prisma.saleInvoice.findFirst({
    where: { companyId, saleId },
    select: { id: true },
  });
  if (!invoice) return null;

  const version = await prisma.invoiceDocumentVersion.findFirst({
    where: versionNumber
      ? { invoiceId: invoice.id, version: versionNumber }
      : { invoiceId: invoice.id },
    orderBy: versionNumber ? undefined : { version: "desc" },
    select: { id: true },
  });
  if (!version) return null;

  const anchor = await prisma.documentAnchor.findFirst({
    where: { companyId, documentVersionId: version.id },
    select: ANCHOR_SELECT,
  });
  return anchor ? toRecord(anchor as never) : null;
}

/** All registry records for a sale's invoice, keyed lookup for the UI. */
export async function listDocumentAnchors(
  companyId: string,
  saleId: string,
): Promise<DocumentAnchorRecord[]> {
  const invoice = await prisma.saleInvoice.findFirst({
    where: { companyId, saleId },
    select: { id: true },
  });
  if (!invoice) return [];

  const versions = await prisma.invoiceDocumentVersion.findMany({
    where: { invoiceId: invoice.id },
    select: { id: true },
  });
  if (versions.length === 0) return [];

  const anchors = await prisma.documentAnchor.findMany({
    where: {
      companyId,
      documentVersionId: { in: versions.map((v) => v.id) },
    },
    select: ANCHOR_SELECT,
  });
  return (anchors as never[]).map(toRecord);
}
