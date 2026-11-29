"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SubmitButton } from "@/components/shared/submit-button";
import { FieldError } from "@/components/shared/field-error";
import {
  createPartnerAction,
  updatePartnerAction,
} from "@/lib/actions/partners";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";
import type { ActionResult } from "@/lib/errors";
import type { PartnerRow } from "@/lib/queries/partners";

interface PartnerFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  partner: PartnerRow | null;
}

export function PartnerFormDialog({
  open,
  onOpenChange,
  partner,
}: PartnerFormDialogProps) {
  const router = useRouter();
  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(partner ? updatePartnerAction : createPartnerAction, undefined);

  useActionFeedback(state, {
    successMessage: "Mitra disimpan.",
    onSuccess: () => {
      onOpenChange(false);
      router.refresh();
    },
  });

  const errors = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>
            {partner ? `Ubah ${partner.name}` : "Mitra Usaha Baru"}
          </DialogTitle>
          <DialogDescription>
            {partner
              ? "Perbarui data kontak dan jenis mitra."
              : "Tambahkan pelanggan atau pemasok baru untuk perusahaan."}
          </DialogDescription>
        </DialogHeader>

        <form action={formAction} className="space-y-4">
          {partner ? (
            <input type="hidden" name="partnerId" value={partner.id} />
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="partner-name">Nama Mitra</Label>
              <Input
                id="partner-name"
                name="name"
                defaultValue={partner?.name}
                placeholder="Contoh: Toko Berkah Jaya"
                maxLength={150}
                required
                aria-invalid={Boolean(errors?.name)}
              />
              <FieldError messages={errors?.name} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="partner-code">Kode (opsional)</Label>
              <Input
                id="partner-code"
                name="code"
                defaultValue={partner?.code ?? ""}
                placeholder="Contoh: CUST-001"
                maxLength={30}
                aria-invalid={Boolean(errors?.code)}
              />
              <FieldError messages={errors?.code} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="partner-type">Jenis Mitra</Label>
              <Select
                name="partnerType"
                defaultValue={partner?.partnerType ?? "CUSTOMER"}
              >
                <SelectTrigger
                  id="partner-type"
                  aria-invalid={Boolean(errors?.partnerType)}
                >
                  <SelectValue placeholder="Pilih jenis" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CUSTOMER">Pelanggan</SelectItem>
                  <SelectItem value="SUPPLIER">Pemasok</SelectItem>
                  <SelectItem value="BOTH">Pelanggan & Pemasok</SelectItem>
                </SelectContent>
              </Select>
              <FieldError messages={errors?.partnerType} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="partner-phone">Telepon (opsional)</Label>
              <Input
                id="partner-phone"
                name="phone"
                type="tel"
                defaultValue={partner?.phone ?? ""}
                placeholder="08xxxxxxxxxx"
                maxLength={30}
                aria-invalid={Boolean(errors?.phone)}
              />
              <FieldError messages={errors?.phone} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="partner-email">Email (opsional)</Label>
            <Input
              id="partner-email"
              name="email"
              type="email"
              defaultValue={partner?.email ?? ""}
              placeholder="nama@perusahaan.com"
              maxLength={150}
              aria-invalid={Boolean(errors?.email)}
            />
            <FieldError messages={errors?.email} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="partner-address">Alamat (opsional)</Label>
            <Textarea
              id="partner-address"
              name="address"
              defaultValue={partner?.address ?? ""}
              placeholder="Alamat lengkap mitra"
              maxLength={300}
              rows={2}
              aria-invalid={Boolean(errors?.address)}
            />
            <FieldError messages={errors?.address} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="partner-npwp">NPWP (opsional)</Label>
              <Input
                id="partner-npwp"
                name="npwp"
                defaultValue={partner?.npwp ?? ""}
                placeholder="01.234.567.8-901.000"
                maxLength={30}
                aria-invalid={Boolean(errors?.npwp)}
              />
              <FieldError messages={errors?.npwp} />
            </div>
            <label className="flex w-fit cursor-pointer items-center gap-2 self-end rounded-lg border border-border bg-muted/30 px-3 py-2">
              <input
                type="checkbox"
                name="pph23Exempt"
                defaultChecked={partner?.pph23Exempt ?? false}
                className="size-3.5 accent-primary"
              />
              <span className="text-[12px] font-medium">
                Bebas potong PPh 23
              </span>
            </label>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="partner-notes">Catatan (opsional)</Label>
            <Textarea
              id="partner-notes"
              name="notes"
              defaultValue={partner?.notes ?? ""}
              placeholder="Catatan tambahan tentang mitra"
              maxLength={1000}
              rows={2}
              aria-invalid={Boolean(errors?.notes)}
            />
            <FieldError messages={errors?.notes} />
          </div>

          <DialogFooter className="gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              Batal
            </Button>
            <SubmitButton size="sm" pendingText="Menyimpan…">
              {partner ? "Simpan Perubahan" : "Tambah Mitra"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
