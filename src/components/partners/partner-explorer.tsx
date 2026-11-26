"use client";

import { useActionState, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CircleCheck,
  CircleX,
  Handshake,
  Mail,
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  Search,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { SubmitButton } from "@/components/shared/submit-button";
import { cn } from "@/lib/utils";
import {
  activatePartnerAction,
  deactivatePartnerAction,
} from "@/lib/actions/partners";
import type { ActionResult } from "@/lib/errors";
import type { PartnerRow } from "@/lib/queries/partners";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";
import { PartnerFormDialog } from "@/components/partners/partner-form-dialog";
import { PartnerDetailDialog } from "@/components/partners/partner-detail-dialog";

type KindFilter = "all" | "customer" | "supplier";
type StatusFilter = "all" | "active" | "inactive";
type ConfirmKind = "deactivate" | null;

const TYPE_LABELS: Record<PartnerRow["partnerType"], string> = {
  CUSTOMER: "Pelanggan",
  SUPPLIER: "Pemasok",
  BOTH: "Pelanggan & Pemasok",
};

const TYPE_BADGE: Record<PartnerRow["partnerType"], string> = {
  CUSTOMER:
    "border-sky-500/20 bg-sky-500/10 text-sky-700",
  SUPPLIER:
    "border-violet-500/20 bg-violet-500/10 text-violet-700",
  BOTH:
    "border-teal-500/20 bg-teal-500/10 text-teal-700",
};

interface PartnerExplorerProps {
  partners: PartnerRow[];
  canManage: boolean;
}

function matchesKind(partner: PartnerRow, kind: KindFilter): boolean {
  if (kind === "customer") {
    return partner.partnerType === "CUSTOMER" || partner.partnerType === "BOTH";
  }
  if (kind === "supplier") {
    return partner.partnerType === "SUPPLIER" || partner.partnerType === "BOTH";
  }
  return true;
}

export function PartnerExplorer({
  partners,
  canManage,
}: PartnerExplorerProps) {
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PartnerRow | null>(null);
  const [viewing, setViewing] = useState<PartnerRow | null>(null);

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    return partners.filter((partner) => {
      if (!matchesKind(partner, kindFilter)) return false;
      if (statusFilter === "active" && !partner.isActive) return false;
      if (statusFilter === "inactive" && partner.isActive) return false;
      if (
        search &&
        !partner.name.toLowerCase().includes(search) &&
        !(partner.code ?? "").toLowerCase().includes(search) &&
        !(partner.phone ?? "").toLowerCase().includes(search) &&
        !(partner.email ?? "").toLowerCase().includes(search)
      ) {
        return false;
      }
      return true;
    });
  }, [partners, query, kindFilter, statusFilter]);

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(partner: PartnerRow) {
    setEditing(partner);
    setFormOpen(true);
  }

  return (
    <>
      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-[240px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari nama, kode, telepon, atau email…"
              aria-label="Cari mitra usaha"
              className="h-9 pl-9"
            />
          </div>

          <Select
            value={kindFilter}
            onValueChange={(value) => setKindFilter(value as KindFilter)}
          >
            <SelectTrigger className="h-9 w-[170px] text-[12px]">
              <SelectValue placeholder="Semua jenis" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Jenis</SelectItem>
              <SelectItem value="customer">Pelanggan</SelectItem>
              <SelectItem value="supplier">Pemasok</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={statusFilter}
            onValueChange={(value) => setStatusFilter(value as StatusFilter)}
          >
            <SelectTrigger className="h-9 w-[130px] text-[12px]">
              <SelectValue placeholder="Semua status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua Status</SelectItem>
              <SelectItem value="active">Aktif</SelectItem>
              <SelectItem value="inactive">Nonaktif</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {canManage ? (
          <Button size="sm" className="gap-1.5" onClick={openCreate}>
            <Plus className="size-3.5" />
            Mitra Baru
          </Button>
        ) : null}
      </div>

      <SectionCard
        title="Daftar Mitra Usaha"
        description={`${filtered.length} mitra ditampilkan dari ${partners.length} mitra terdaftar.`}
      >
        {partners.length === 0 ? (
          <EmptyState
            icon={<Handshake className="size-5" />}
            title="Belum ada mitra usaha"
            description={
              canManage
                ? "Tambahkan pelanggan atau pemasok pertama untuk perusahaan Anda."
                : "Belum ada mitra terdaftar untuk perusahaan ini."
            }
            action={
              canManage ? (
                <Button size="sm" className="gap-1.5" onClick={openCreate}>
                  <Plus className="size-3.5" />
                  Mitra Baru
                </Button>
              ) : undefined
            }
            className="border-0 bg-transparent py-10"
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Search className="size-5" />}
            title="Tidak ada mitra yang cocok"
            description="Coba ubah kata kunci atau filter yang dipilih."
            className="border-0 bg-transparent py-10"
          />
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[760px]">
              <div className="flex items-center gap-3 border-b border-border/70 px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                <span className="min-w-0 flex-1">Nama & Kontak</span>
                <span className="hidden w-[130px] lg:block">Jenis</span>
                <span className="w-[80px]">Status</span>
                <span className="hidden w-[110px] sm:block">Tanggal Dibuat</span>
                <span className="w-9" />
              </div>
              <ul className="divide-y divide-border/50">
                {filtered.map((partner) => (
                  <PartnerRowItem
                    key={partner.id}
                    partner={partner}
                    canManage={canManage}
                    onEdit={openEdit}
                    onView={setViewing}
                  />
                ))}
              </ul>
            </div>
          </div>
        )}
      </SectionCard>

      <PartnerFormDialog
        key={editing?.id ?? "new"}
        open={formOpen}
        onOpenChange={setFormOpen}
        partner={editing}
      />
      <PartnerDetailDialog
        partner={viewing}
        open={viewing !== null}
        onOpenChange={(open) => {
          if (!open) setViewing(null);
        }}
      />
    </>
  );
}

function PartnerRowItem({
  partner,
  canManage,
  onEdit,
  onView,
}: {
  partner: PartnerRow;
  canManage: boolean;
  onEdit: (partner: PartnerRow) => void;
  onView: (partner: PartnerRow) => void;
}) {
  const [confirm, setConfirm] = useState<ConfirmKind>(null);

  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="w-[86px] shrink-0 font-mono text-[11.5px] font-medium text-foreground">
          {partner.code ?? "—"}
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onView(partner)}
              className="truncate text-[12.5px] font-medium text-foreground underline-offset-2 hover:underline"
            >
              {partner.name}
            </button>
          </div>
          <p className="mt-0.5 flex items-center gap-2 truncate text-[10.5px] text-muted-foreground">
            {partner.phone ? (
              <span className="inline-flex items-center gap-0.5">
                <Phone className="size-3 shrink-0" />
                {partner.phone}
              </span>
            ) : null}
            {partner.email ? (
              <span className="inline-flex items-center gap-0.5">
                <Mail className="size-3 shrink-0" />
                {partner.email}
              </span>
            ) : null}
            {!partner.phone && !partner.email ? (
              <span className="truncate">{partner.address ?? "Tanpa kontak"}</span>
            ) : null}
          </p>
        </div>
      </div>

      <span className="hidden w-[130px] lg:block">
        <Badge
          variant="outline"
          className={cn(
            "border px-1.5 py-0 text-[9.5px] font-medium",
            TYPE_BADGE[partner.partnerType],
          )}
        >
          {TYPE_LABELS[partner.partnerType]}
        </Badge>
      </span>

      <span className="w-[80px]">
        <Badge
          variant="outline"
          className={cn(
            "border px-1.5 py-0 text-[9.5px] font-medium",
            partner.isActive
              ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-700"
              : "border-border bg-muted text-muted-foreground",
          )}
        >
          {partner.isActive ? "Aktif" : "Nonaktif"}
        </Badge>
      </span>

      <span className="hidden w-[110px] text-[11px] text-muted-foreground sm:block">
        {new Date(partner.createdAt).toLocaleDateString("id-ID", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })}
      </span>

      <span className="flex w-9 justify-end">
        {canManage ? (
          <RowActions
            partner={partner}
            onEdit={onEdit}
            onConfirm={setConfirm}
          />
        ) : null}
      </span>

      <ConfirmDeactivateDialog
        partner={partner}
        open={confirm === "deactivate"}
        onOpenChange={(open) => setConfirm(open ? "deactivate" : null)}
      />
    </li>
  );
}

function RowActions({
  partner,
  onEdit,
  onConfirm,
}: {
  partner: PartnerRow;
  onEdit: (partner: PartnerRow) => void;
  onConfirm: (kind: ConfirmKind) => void;
}) {
  const router = useRouter();
  const toggleAction = partner.isActive
    ? deactivatePartnerAction
    : activatePartnerAction;
  const [toggleState, toggleFormAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(toggleAction, undefined);
  const toggleFormRef = useRef<HTMLFormElement>(null);

  useActionFeedback(toggleState, {
    onSuccess: () => router.refresh(),
  });

  return (
    <>
      <form ref={toggleFormRef} action={toggleFormAction} className="hidden">
        <input type="hidden" name="partnerId" value={partner.id} />
      </form>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground"
            aria-label={`Aksi mitra ${partner.name}`}
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onSelect={() => onEdit(partner)}>
            <Pencil className="size-3.5" />
            Ubah Mitra
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {partner.isActive ? (
            <DropdownMenuItem
              onSelect={() => onConfirm("deactivate")}
              className="text-destructive"
            >
              <CircleX className="size-3.5" />
              Nonaktifkan
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              onSelect={() => toggleFormRef.current?.requestSubmit()}
            >
              <CircleCheck className="size-3.5" />
              Aktifkan
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

function ConfirmDeactivateDialog({
  partner,
  open,
  onOpenChange,
}: {
  partner: PartnerRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(deactivatePartnerAction, undefined);

  useActionFeedback(state, {
    onSuccess: () => {
      onOpenChange(false);
      router.refresh();
    },
  });

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Nonaktifkan mitra ini?</AlertDialogTitle>
          <AlertDialogDescription>
            Mitra &quot;{partner.name}&quot; tidak akan muncul pada pilihan
            transaksi baru. Data historis tetap tersimpan.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <form action={formAction}>
          <input type="hidden" name="partnerId" value={partner.id} />
          <AlertDialogFooter>
            <AlertDialogCancel type="button">Batal</AlertDialogCancel>
            <SubmitButton size="sm" pendingText="Menonaktifkan…">
              Nonaktifkan
            </SubmitButton>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
