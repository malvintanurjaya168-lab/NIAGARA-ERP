"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { CalendarClock, Plus, Search, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { SubmitButton } from "@/components/shared/submit-button";
import { cn } from "@/lib/utils";
import type { FixedAssetListItem } from "@/lib/queries/fixed-assets";
import { formatDate, formatIDR } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/constants";
import {
  createFixedAssetAction,
  disposeFixedAssetAction,
  runDepreciationAction,
  updateFixedAssetAction,
} from "@/lib/actions/fixed-assets";
import type { ActionResult } from "@/lib/errors";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";

export const FIXED_ASSET_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Aktif",
  FULLY_DEPRECIATED: "Lunas Susut",
  DISPOSED: "Dilepas",
};

const STATUS_STYLES: Record<string, string> = {
  ACTIVE: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700",
  FULLY_DEPRECIATED: "border-sky-500/20 bg-sky-500/10 text-sky-700",
  DISPOSED: "border-border bg-muted text-muted-foreground",
};

function AssetStatusBadge({ status }: { status: string }) {
  return (
    <Badge
      variant="outline"
      className={cn("border px-1.5 py-0 text-[9.5px] font-medium", STATUS_STYLES[status])}
    >
      {FIXED_ASSET_STATUS_LABELS[status] ?? status}
    </Badge>
  );
}

function currentMonthValue(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

function FieldError({ errors, name }: { errors?: Record<string, string[]>; name: string }) {
  const message = errors?.[name]?.[0];
  return message ? <p className="mt-1 text-[11px] text-destructive">{message}</p> : null;
}

/* ------------------------------ create -------------------------------- */

function CreateAssetDialog({ canManage }: { canManage: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(createFixedAssetAction, undefined);
  const errors = state && !state.ok ? state.fieldErrors : undefined;
  useActionFeedback(state, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5" disabled={!canManage}>
          <Plus className="size-3.5" />
          Aset Baru
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Register Aset Tetap Baru</DialogTitle>
          <DialogDescription>
            Jurnal perolehan (Debit Aset Tetap / Kredit kas-bank atau utang) dibuat otomatis.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="fa-code">Kode Aset</Label>
              <Input id="fa-code" name="code" required placeholder="FA-0001" className="mt-1" />
              <FieldError errors={errors} name="code" />
            </div>
            <div>
              <Label htmlFor="fa-acq">Tanggal Perolehan</Label>
              <Input id="fa-acq" name="acquisitionDate" type="date" required className="mt-1" />
              <FieldError errors={errors} name="acquisitionDate" />
            </div>
          </div>
          <div>
            <Label htmlFor="fa-name">Nama Aset</Label>
            <Input id="fa-name" name="name" required placeholder="Mesin produksi / laptop / kendaraan" className="mt-1" />
            <FieldError errors={errors} name="name" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="fa-cat">Kategori</Label>
              <Input id="fa-cat" name="category" placeholder="Peralatan, Kendaraan…" className="mt-1" />
            </div>
            <div>
              <Label htmlFor="fa-life">Umur Ekonomis (bulan)</Label>
              <Input id="fa-life" name="usefulLifeMonths" type="number" min={1} max={600} required placeholder="60" className="mt-1" />
              <FieldError errors={errors} name="usefulLifeMonths" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label htmlFor="fa-cost">Harga Perolehan</Label>
              <Input id="fa-cost" name="cost" type="number" min={1} step="0.01" required className="mt-1" />
              <FieldError errors={errors} name="cost" />
            </div>
            <div>
              <Label htmlFor="fa-salvage">Nilai Residu</Label>
              <Input id="fa-salvage" name="salvageValue" type="number" min={0} step="0.01" defaultValue={0} className="mt-1" />
            </div>
            <div>
              <Label htmlFor="fa-method">Metode</Label>
              <Input id="fa-method" value="Garis Lurus" disabled className="mt-1" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="fa-pay">Metode Bayar</Label>
              <Select name="paymentMethod" defaultValue="CASH">
                <SelectTrigger id="fa-pay" className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.map((m) => (
                    <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="mt-6 flex items-center gap-2 text-[13px]">
              <input type="checkbox" name="onCredit" value="true" className="size-4 accent-primary" />
              Dibeli secara kredit (Utang Usaha)
            </label>
          </div>
          <div>
            <Label htmlFor="fa-notes">Catatan</Label>
            <Input id="fa-notes" name="notes" className="mt-1" />
          </div>
          {state && !state.ok ? (
            <p className="text-[12px] text-destructive">{state.error}</p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Batal</Button>
            <SubmitButton>Simpan Aset</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------- depreciation run ---------------------------- */

function DepreciationRunDialog({ canManage }: { canManage: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(runDepreciationAction, undefined);
  const errors = state && !state.ok ? state.fieldErrors : undefined;
  useActionFeedback(state, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="gap-1.5" disabled={!canManage}>
          <CalendarClock className="size-3.5" />
          Jalankan Penyusutan
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Jalankan Penyusutan Periode</DialogTitle>
          <DialogDescription>
            Memposting penyusutan garis lurus untuk semua aset eligible pada periode tersebut. Aset yang sudah memiliki baris periode ini dilewati (idempotent).
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-3">
          <div>
            <Label htmlFor="dep-period">Periode (YYYY-MM)</Label>
            <Input
              id="dep-period"
              name="periodMonth"
              type="month"
              required
              defaultValue={currentMonthValue()}
              className="mt-1"
            />
            <FieldError errors={errors} name="periodMonth" />
          </div>
          {state && !state.ok ? (
            <p className="text-[12px] text-destructive">{state.error}</p>
          ) : state?.ok ? (
            <p className="text-[12px] text-emerald-600">{state.message}</p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Batal</Button>
            <SubmitButton>Posting Penyusutan</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ dispose -------------------------------- */

function DisposeAssetDialog({ asset, canManage }: { asset: FixedAssetListItem; canManage: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(disposeFixedAssetAction, undefined);
  useActionFeedback(state, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  const nbv = Number(asset.netBookValue);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-[11px] text-muted-foreground" disabled={!canManage || asset.status === "DISPOSED"}>
          <Trash2 className="size-3" />
          Lepas
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Lepaskan Aset {asset.code}?</DialogTitle>
          <DialogDescription>
            Nilai buku bersih saat ini {formatIDR(nbv)}. Laba/rugi pelepasan diposting ke akun yang terpetakan.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="assetId" value={asset.id} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={`disp-date-${asset.id}`}>Tanggal Lepas</Label>
              <Input id={`disp-date-${asset.id}`} name="disposalDate" type="date" required className="mt-1" />
            </div>
            <div>
              <Label htmlFor={`disp-proc-${asset.id}`}>Hasil Penjualan</Label>
              <Input id={`disp-proc-${asset.id}`} name="disposalProceeds" type="number" min={0} step="0.01" defaultValue={0} className="mt-1" />
            </div>
          </div>
          <div>
            <Label htmlFor={`disp-pay-${asset.id}`}>Metode Penerimaan</Label>
            <Select name="paymentMethod" defaultValue="CASH">
              <SelectTrigger id={`disp-pay-${asset.id}`} className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAYMENT_METHODS.map((m) => (
                  <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {state && !state.ok ? (
            <p className="text-[12px] text-destructive">{state.error}</p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Batal</Button>
            <SubmitButton>Lepaskan Aset</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------- main --------------------------------- */

export function FixedAssetsExplorer({
  assets,
  canManage,
}: {
  assets: FixedAssetListItem[];
  canManage: boolean;
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    return assets.filter((asset) => {
      if (statusFilter !== "all" && asset.status !== statusFilter) return false;
      if (
        search &&
        !asset.code.toLowerCase().includes(search) &&
        !asset.name.toLowerCase().includes(search) &&
        !(asset.category ?? "").toLowerCase().includes(search)
      ) {
        return false;
      }
      return true;
    });
  }, [assets, query, statusFilter]);

  const totalNbv = filtered.reduce((sum, a) => sum + Number(a.netBookValue), 0);

  return (
    <>
      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-[240px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari kode, nama, kategori…"
              aria-label="Cari aset"
              className="h-9 pl-9"
            />
          </div>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 w-[160px] text-[12px]">
              <SelectValue placeholder="Semua status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Status</SelectItem>
              <SelectItem value="ACTIVE">Aktif</SelectItem>
              <SelectItem value="FULLY_DEPRECIATED">Lunas Susut</SelectItem>
              <SelectItem value="DISPOSED">Dilepas</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2">
          <DepreciationRunDialog canManage={canManage} />
          <CreateAssetDialog canManage={canManage} />
        </div>
      </div>

      <SectionCard
        title="Register Aset Tetap"
        description={`${filtered.length} aset ditampilkan. Total nilai buku bersih: ${formatIDR(totalNbv)}.`}
      >
        {assets.length === 0 ? (
          <EmptyState
            icon={<Search className="size-5" />}
            title="Belum ada aset tetap"
            description={
              canManage
                ? "Register aset pertama perusahaan Anda."
                : "Belum ada aset tetap yang tercatat."
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Search className="size-5" />}
            title="Tidak ada hasil"
            description="Coba ubah kata kunci atau filter status."
          />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kode</TableHead>
                  <TableHead>Nama Aset</TableHead>
                  <TableHead>Kategori</TableHead>
                  <TableHead>Tgl Perolehan</TableHead>
                  <TableHead className="text-right">Harga Perolehan</TableHead>
                  <TableHead className="text-right">Akumulasi</TableHead>
                  <TableHead className="text-right">Nilai Buku</TableHead>
                  <TableHead className="text-right">/Bulan</TableHead>
                  <TableHead>Periode</TableHead>
                  <TableHead>Status</TableHead>
                  {canManage ? <TableHead className="w-[90px]" /> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((asset) => (
                  <TableRow key={asset.id}>
                    <TableCell className="font-mono text-[12px]">{asset.code}</TableCell>
                    <TableCell className="font-medium">{asset.name}</TableCell>
                    <TableCell className="text-muted-foreground">{asset.category ?? "—"}</TableCell>
                    <TableCell className="text-muted-foreground">{formatDate(asset.acquisitionDate)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(Number(asset.cost))}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(Number(asset.accumulatedDepreciation))}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{formatIDR(Number(asset.netBookValue))}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(Number(asset.monthlyDepreciation))}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {asset.depreciatedPeriods}/{asset.usefulLifeMonths}
                    </TableCell>
                    <TableCell><AssetStatusBadge status={asset.status} /></TableCell>
                    {canManage ? (
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <AssetEditDialog asset={asset} />
                          <DisposeAssetDialog asset={asset} canManage={canManage} />
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </SectionCard>
    </>
  );
}

/* ------------------------------ edit ----------------------------------- */

function AssetEditDialog({ asset }: { asset: FixedAssetListItem }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(updateFixedAssetAction, undefined);
  useActionFeedback(state, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]">Ubah</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ubah Aset {asset.code}</DialogTitle>
          <DialogDescription>
            Hanya kolom deskriptif yang dapat diubah — nilai finansial terkunci setelah jurnal perolehan dibuat.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="assetId" value={asset.id} />
          <div>
            <Label htmlFor={`edit-name-${asset.id}`}>Nama Aset</Label>
            <Input id={`edit-name-${asset.id}`} name="name" required defaultValue={asset.name} className="mt-1" />
          </div>
          <div>
            <Label htmlFor={`edit-cat-${asset.id}`}>Kategori</Label>
            <Input id={`edit-cat-${asset.id}`} name="category" defaultValue={asset.category ?? ""} className="mt-1" />
          </div>
          {state && !state.ok ? (
            <p className="text-[12px] text-destructive">{state.error}</p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Batal</Button>
            <SubmitButton>Simpan</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
