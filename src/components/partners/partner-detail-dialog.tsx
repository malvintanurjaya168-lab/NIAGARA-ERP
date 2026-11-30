"use client";

import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { PartnerRow } from "@/lib/queries/partners";

const TYPE_LABELS: Record<PartnerRow["partnerType"], string> = {
  CUSTOMER: "Pelanggan",
  SUPPLIER: "Pemasok",
  BOTH: "Pelanggan & Pemasok",
};

interface PartnerDetailDialogProps {
  partner: PartnerRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function DetailRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
        {label}
      </p>
      <p className="text-[12.5px] text-foreground">{value || "—"}</p>
    </div>
  );
}

export function PartnerDetailDialog({
  partner,
  open,
  onOpenChange,
}: PartnerDetailDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {partner?.name}
            {partner ? (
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
            ) : null}
          </DialogTitle>
          <DialogDescription>
            {partner ? TYPE_LABELS[partner.partnerType] : ""}
          </DialogDescription>
        </DialogHeader>

        {partner ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            <DetailRow label="Kode" value={partner.code} />
            <DetailRow label="Jenis" value={TYPE_LABELS[partner.partnerType]} />
            <DetailRow label="Telepon" value={partner.phone} />
            <DetailRow label="Email" value={partner.email} />
            <div className="col-span-2">
              <DetailRow label="Alamat" value={partner.address} />
            </div>
            <div className="col-span-2">
              <DetailRow label="Catatan" value={partner.notes} />
            </div>
            <DetailRow
              label="Tanggal Dibuat"
              value={new Date(partner.createdAt).toLocaleDateString("id-ID", {
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
            />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
