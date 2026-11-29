// ---------------------------------------------------------------------------
// Private invoice object storage (Step 13.1).
//
// PDFs live in a PRIVATE Supabase Storage bucket, accessed server-side only
// through the Storage REST API with the service-role key. No public URLs are
// ever generated; downloads flow through the authenticated Next.js route.
//
// Production prerequisites (not created by this code):
//   - A private bucket, default name "invoice-documents" (override with
//     INVOICE_STORAGE_BUCKET).
//   - Env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// Until those exist, getDefaultInvoiceStorage() throws a config error and no
// invoice document can be generated — there is intentionally no fallback to
// public storage or Postgres bytea columns.
// ---------------------------------------------------------------------------

export interface InvoiceObjectStorage {
  /**
   * Stores bytes at `path`. MUST fail when the object already exists —
   * document versions are immutable and must never be overwritten.
   */
  put(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Returns the stored bytes; throws InvoiceStorageError(404) if missing. */
  get(path: string): Promise<Uint8Array>;
}

export class InvoiceStorageError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "InvoiceStorageError";
    this.status = status;
  }
}

export class InvoiceStorageConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvoiceStorageConfigError";
  }
}

/** Object path: invoices/<companyId>/<invoiceNumber>/v<version>.pdf */
export function invoiceStoragePath(params: {
  companyId: string;
  invoiceNumber: string;
  version: number;
}): string {
  const safeNumber = params.invoiceNumber.replace(/[^A-Za-z0-9._-]/g, "_");
  return `invoices/${params.companyId}/${safeNumber}/v${params.version}.pdf`;
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

export function createSupabaseInvoiceStorage(
  env: NodeJS.ProcessEnv = process.env,
): InvoiceObjectStorage {
  const baseUrl = env.SUPABASE_URL?.replace(/\/+$/, "");
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = env.INVOICE_STORAGE_BUCKET ?? "invoice-documents";
  if (!baseUrl || !serviceKey) {
    throw new InvoiceStorageConfigError(
      "Penyimpanan invoice belum dikonfigurasi. Set SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY, lalu buat bucket privat invoice-documents.",
    );
  }

  const objectUrl = (path: string) =>
    `${baseUrl}/storage/v1/object/${bucket}/${encodePath(path)}`;

  return {
    async put(path, bytes, contentType) {
      const res = await fetch(objectUrl(path), {
        method: "POST",
        headers: {
          authorization: `Bearer ${serviceKey}`,
          "content-type": contentType,
          // Never overwrite an existing immutable document version.
          "x-upsert": "false",
        },
        body: bytes as unknown as BodyInit,
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        throw new InvoiceStorageError(
          `Gagal mengunggah dokumen invoice (${res.status}) ${detail.slice(0, 200)}`,
          res.status,
        );
      }
    },
    async get(path) {
      const res = await fetch(objectUrl(path), {
        method: "GET",
        headers: { authorization: `Bearer ${serviceKey}` },
      });
      if (!res.ok) {
        throw new InvoiceStorageError(
          `Gagal membaca dokumen invoice (${res.status})`,
          res.status,
        );
      }
      return new Uint8Array(await res.arrayBuffer());
    },
  };
}

let defaultStorage: InvoiceObjectStorage | null = null;

/** Lazily builds the Supabase adapter; throws config error if env missing. */
export function getDefaultInvoiceStorage(): InvoiceObjectStorage {
  if (!defaultStorage) defaultStorage = createSupabaseInvoiceStorage();
  return defaultStorage;
}

/** Test hook: inject a fake storage adapter. */
export function setDefaultInvoiceStorageForTests(storage: InvoiceObjectStorage | null) {
  defaultStorage = storage;
}
