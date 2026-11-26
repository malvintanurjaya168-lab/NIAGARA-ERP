"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SubmitButton } from "@/components/shared/submit-button";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";
import { formatIDR, formatQuantity } from "@/lib/format";
import { initializeCostingAction } from "@/lib/actions/costing";
import type { ActionResult } from "@/lib/errors";
import type { CostingPreview } from "@/lib/queries/costing";

const METHOD_LABEL: Record<string, string> = {
  LAST_COST: "Harga Pembelian Terakhir",
  WEIGHTED_AVERAGE: "Rata-rata Tertimbang",
  FIFO: "FIFO (First-In First-Out)",
};

export function CostingSettings({
  preview,
  canActivate,
}: {
  preview: CostingPreview;
  canActivate: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<"FIFO" | "WEIGHTED_AVERAGE" | null>(
    null,
  );
  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(initializeCostingAction, undefined);

  useActionFeedback(state, {
    onSuccess: () => {
      setPending(null);
      router.refresh();
    },
  });

  const activated = preview.method !== "LAST_COST";

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
          <Scale className="size-3.5" />
          Metode Costing
        </span>
        <span className="text-right text-[12px] font-medium">
          {METHOD_LABEL[preview.method] ?? preview.method}
        </span>
      </div>

      {activated ? (
        <p className="text-[10.5px] text-muted-foreground">
          Diaktifkan pada {preview.activatedAt?.toLocaleDateString("id-ID") ??
            "-"}
          . Metode costing terkunci dan tidak dapat diubah.
        </p>
      ) : canActivate ? (
        <div className="space-y-2">
          <p className="text-[10.5px] text-muted-foreground">
            Pilih metode untuk menghitung HPP persediaan. Aktivasi membuat data
            biaya awal untuk seluruh produk existing.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPending("WEIGHTED_AVERAGE")}
            >
              Rata-rata Tertimbang
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPending("FIFO")}
            >
              FIFO
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-[10.5px] text-muted-foreground">
          Hanya OWNER yang dapat mengaktifkan metode costing.
        </p>
      )}

      <Dialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
      >
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>
              Aktifkan Costing {pending === "FIFO" ? "FIFO" : "Rata-rata"}
            </DialogTitle>
            <DialogDescription>
              Ini adalah proses satu kali. Metode tidak dapat diubah setelah
              diaktifkan.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 rounded-md border border-border/60 bg-muted/40 p-3 text-[11.5px]">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Produk dengan stok</span>
              <span className="font-medium">
                {preview.productsWithStock} / {preview.productCount}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">
                Total kuantitas (satuan dasar)
              </span>
              <span className="font-medium">
                {formatQuantity(preview.totalBaseQuantity)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">
                Perkiraan nilai stok awal
              </span>
              <span className="font-medium">
                {formatIDR(preview.estimatedValue)}
              </span>
            </div>
            <p className="border-t border-border/60 pt-2 text-[10.5px] text-muted-foreground">
              Biaya stok awal merupakan perkiraan berdasarkan Harga Beli
              Terakhir saat ini, karena data perolehan historis tidak
              tersedia. Pastikan invarian stok valid sebelum melanjutkan.
            </p>
            {!preview.stockInvariantOk ? (
              <p className="text-[10.5px] font-medium text-destructive">
                Invarian stok tidak valid — inisialisasi akan ditolak.
              </p>
            ) : null}
          </div>

          {state && !state.ok ? (
            <p className="text-[11.5px] text-destructive">{state.error}</p>
          ) : null}

          <form action={formAction}>
            <input type="hidden" name="method" value={pending ?? ""} />
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setPending(null)}
              >
                Batal
              </Button>
              <SubmitButton
                size="sm"
                pendingText="Mengaktifkan…"
                disabled={!preview.stockInvariantOk}
              >
                Aktifkan Costing
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
