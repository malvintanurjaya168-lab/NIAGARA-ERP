import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ShieldCheck, ShieldAlert, ShieldQuestion } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { Button } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth-guards";
import { can } from "@/lib/roles";
import { getInvoiceSaleSource, listInvoiceVersions } from "@/lib/invoices/queries";
import { verifyInvoiceDocument } from "@/lib/invoices/service";
import { getDocumentAnchorForVersion } from "@/lib/invoices/anchors";
import { AnchorRegisterButton } from "@/components/invoices/anchor-register-button";
import {
  InvoiceStorageConfigError,
  InvoiceStorageError,
} from "@/lib/invoices/storage";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Verifikasi Invoice" };

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  COMPLETED: "LUNAS",
  VOIDED: "DIBATALKAN",
};

/**
 * GET /sales/[id]/invoice/verify?v=N — authenticated document integrity
 * verification. Read-only: it never regenerates documents except through the
 * hash-verified deterministic restore, and never mutates invoice metadata.
 */
export default async function InvoiceVerifyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ v?: string }>;
}) {
  const user = await requirePagePermission("sales.invoice");
  const { id } = await params;
  const { v } = await searchParams;

  const viewAll = can(user.role, "sales.viewAll");
  const sale = await getInvoiceSaleSource(user.companyId, id, {
    userId: user.id,
    viewAll,
  });
  if (!sale) notFound();

  const versionParam = v === undefined ? null : Number(v);
  const requestedVersion =
    versionParam !== null && Number.isInteger(versionParam) && versionParam >= 1
      ? versionParam
      : null;

  const versions = await listInvoiceVersions(user.companyId, id);
  if (versions.length === 0) notFound();

  let result: Awaited<ReturnType<typeof verifyInvoiceDocument>> | null = null;
  let fatal: string | null = null;
  try {
    result = await verifyInvoiceDocument(
      { id: user.id, companyId: user.companyId, fullName: user.fullName, role: user.role },
      id,
      requestedVersion,
    );
  } catch (error) {
    if (error instanceof InvoiceStorageConfigError) {
      fatal = error.message;
    } else if (error instanceof InvoiceStorageError) {
      fatal = error.message;
    } else {
      throw error;
    }
  }

  const report = result?.ok ? result.report : null;
  const anchor = report
    ? await getDocumentAnchorForVersion(user.companyId, id, report.version)
    : null;
  const backHref = `/sales/${id}`;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Invoice"
        title={`Verifikasi ${report?.invoiceNumber ?? `transaksi ${sale.transactionNumber}`}`}
        description="Pemeriksaan integritas dokumen terhadap hash yang tercatat."
        actions={
          <Button asChild variant="ghost" size="sm" className="gap-1.5">
            <Link href={backHref}>
              <ArrowLeft className="size-3.5" />
              Kembali
            </Link>
          </Button>
        }
      />

      {versions.length > 1 ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-[11.5px]">
          <span className="text-muted-foreground">Versi:</span>
          {versions.map((ver) => (
            <Link
              key={ver.id}
              href={`/sales/${id}/invoice/verify?v=${ver.version}`}
              className={`rounded-md border px-2 py-1 font-medium ${
                (report?.version ?? versions[0].version) === ver.version
                  ? "border-primary/40 bg-primary/8 text-primary"
                  : "border-border/70 text-muted-foreground hover:text-foreground"
              }`}
            >
              v{ver.version}
              {ver.statusSnapshot === "VOIDED" ? " · Batal" : ""}
            </Link>
          ))}
        </div>
      ) : null}

      {fatal ? (
        <SectionCard title="Verifikasi tidak dapat dilakukan">
          <p className="text-[12.5px] text-muted-foreground">{fatal}</p>
        </SectionCard>
      ) : result && !result.ok ? (
        <SectionCard title="Verifikasi tidak dapat dilakukan">
          <p className="text-[12.5px] text-muted-foreground">{result.error}</p>
        </SectionCard>
      ) : report ? (
        <SectionCard
          title={`Dokumen versi ${report.version}`}
          description={report.detail}
          action={<VerificationBadge status={report.status} />}
        >
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <Field label="Nomor Invoice" value={report.invoiceNumber} mono />
            <Field
              label="Status Saat Diterbitkan"
              value={STATUS_LABEL[report.statusSnapshot] ?? report.statusSnapshot}
            />
            <Field label="Tanggal Terbit" value={formatDateTime(report.issuedAt)} />
            <Field
              label="Hash PDF Tercatat"
              value={`${report.pdfSha256Stored.slice(0, 16)}…`}
              mono
            />
            <Field
              label="Hash PDF Dihitung"
              value={
                report.pdfSha256Computed
                  ? `${report.pdfSha256Computed.slice(0, 16)}…`
                  : "—"
              }
              mono
            />
            <Field
              label="Hash Snapshot"
              value={
                report.snapshotHash === "MATCH"
                  ? "Cocok"
                  : report.snapshotHash === "MISMATCH"
                    ? "TIDAK COCOK"
                    : "Tidak dapat diperiksa"
              }
            />
            <Field
              label="Pemulihan Objek"
              value={report.restored ? "Dipulihkan dari snapshot terverifikasi" : "Tidak diperlukan"}
            />
          </dl>
          {report.status !== "VALID" ? (
            <p className="mt-4 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11.5px] text-amber-700">
              Hasil ini tidak mengubah dokumen atau metadata apa pun. File tidak
              ditimpa dan hash tercatat tidak diubah.
            </p>
          ) : null}
        </SectionCard>
      ) : null}

      {report ? (
        <SectionCard
          className="mt-4"
          title="Registry Anchor (Off-chain)"
          description="Pencatatan hash dokumen di registry internal NIAGARA — bukan anchor blockchain publik."
          action={<RegistryBadge report={report} anchor={anchor} />}
        >
          {anchor ? (
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <Field label="Provider" value={anchor.provider} />
              <Field label="Chain ID" value={anchor.chainId} mono />
              <Field label="Status Registry" value={anchor.status} />
              <Field
                label="Hash Terdaftar"
                value={`${anchor.payloadHash.slice(0, 16)}…`}
                mono
              />
              <Field
                label="Hash PDF Tercatat"
                value={`${report.pdfSha256Stored.slice(0, 16)}…`}
                mono
              />
              <Field
                label="Kecocokan Hash"
                value={
                  anchor.payloadHash === report.pdfSha256Stored
                    ? "Sama"
                    : "BERBEDA"
                }
              />
              <Field
                label="Dicatat Pada"
                value={anchor.anchoredAt ? formatDateTime(anchor.anchoredAt) : "—"}
              />
              <Field
                label="Referensi Transaksi"
                value={anchor.anchorTxHash ?? "— (registry internal)"}
                mono
              />
            </dl>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[12.5px] text-muted-foreground">
                Versi {report.version} belum terdaftar di registry off-chain.
                Hanya hash dokumen yang terverifikasi VALID yang dapat
                didaftarkan.
              </p>
              {report.status === "VALID" ? (
                <AnchorRegisterButton saleId={id} version={report.version} />
              ) : null}
            </div>
          )}
          {anchor && anchor.payloadHash !== report.pdfSha256Stored ? (
            <p className="mt-4 rounded-lg border border-rose-500/25 bg-rose-500/5 px-3 py-2 text-[11.5px] text-rose-700">
              Hash terdaftar tidak cocok dengan hash PDF tercatat — registry
              tidak diubah secara otomatis.
            </p>
          ) : null}
        </SectionCard>
      ) : null}
    </div>
  );
}

type AnchorInfo = Awaited<ReturnType<typeof getDocumentAnchorForVersion>>;

function RegistryBadge({
  report,
  anchor,
}: {
  report: { status: string; pdfSha256Stored: string };
  anchor: AnchorInfo;
}) {
  let status = "UNAVAILABLE";
  if (report.status === "VALID") {
    if (!anchor) status = "NOT_REGISTERED";
    else status = anchor.payloadHash === report.pdfSha256Stored ? "VALID" : "MISMATCH";
  } else {
    status = report.status;
  }
  const map: Record<string, { label: string; cls: string }> = {
    VALID: { label: "VALID", cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700" },
    MISMATCH: { label: "TIDAK COCOK", cls: "border-rose-500/30 bg-rose-500/10 text-rose-700" },
    NOT_REGISTERED: { label: "BELUM TERDAFTAR", cls: "border-amber-500/30 bg-amber-500/10 text-amber-700" },
    UNAVAILABLE: { label: "TIDAK TERSEDIA", cls: "border-amber-500/30 bg-amber-500/10 text-amber-700" },
  };
  const item = map[status] ?? map.UNAVAILABLE;
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold ${item.cls}`}>
      {item.label}
    </span>
  );
}

function VerificationBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string; icon: React.ReactNode }> = {
    VALID: {
      label: "VALID",
      cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700",
      icon: <ShieldCheck className="size-3.5" />,
    },
    MISMATCH: {
      label: "TIDAK COCOK",
      cls: "border-rose-500/30 bg-rose-500/10 text-rose-700",
      icon: <ShieldAlert className="size-3.5" />,
    },
    UNAVAILABLE: {
      label: "TIDAK TERSEDIA",
      cls: "border-amber-500/30 bg-amber-500/10 text-amber-700",
      icon: <ShieldQuestion className="size-3.5" />,
    },
  };
  const item = map[status] ?? map.UNAVAILABLE;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${item.cls}`}
    >
      {item.icon}
      {item.label}
    </span>
  );
}

function Field({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div>
      <dt className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd className={`mt-0.5 text-[12.5px] font-medium ${mono ? "font-mono" : ""}`}>
        {value}
      </dd>
    </div>
  );
}
