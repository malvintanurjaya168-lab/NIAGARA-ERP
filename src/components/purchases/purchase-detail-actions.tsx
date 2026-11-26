"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  PackageCheck,
  Pencil,
  Send,
  XCircle,
} from "lucide-react";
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
import { SubmitButton } from "@/components/shared/submit-button";
import {
  cancelPurchaseAction,
  receivePurchaseAction,
  submitPurchaseAction,
} from "@/lib/actions/purchases";
import type { ActionResult } from "@/lib/errors";
import type { PurchaseDetail } from "@/lib/queries/purchases";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";
import { formatIDR, formatQuantity } from "@/lib/format";

type ConfirmKind = "submit" | "cancel" | null;

export function PurchaseDetailActions({
  purchase,
  canManage,
}: {
  purchase: PurchaseDetail;
  canManage: boolean;
}) {
  const [confirm, setConfirm] = useState<ConfirmKind>(null);
  const [receiveOpen, setReceiveOpen] = useState(false);

  const receivable =
    purchase.status === "ORDERED" || purchase.status === "PARTIALLY_RECEIVED";
  const cancellable =
    purchase.status === "DRAFT" || purchase.status === "ORDERED";

  if (!canManage) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {purchase.status === "DRAFT" ? (
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link href={`/purchases/${purchase.id}/edit`}>
            <Pencil className="size-3.5" />
            Ubah Draft
          </Link>
        </Button>
      ) : null}

      {purchase.status === "DRAFT" ? (
        <Button
          size="sm"
          className="gap-1.5"
          onClick={() => setConfirm("submit")}
        >
          <Send className="size-3.5" />
          Kirim Pesanan
        </Button>
      ) : null}

      {receivable ? (
        <Button
          size="sm"
          className="gap-1.5"
          onClick={() => setReceiveOpen(true)}
        >
          <PackageCheck className="size-3.5" />
          Terima Barang
        </Button>
      ) : null}

      {cancellable ? (
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 text-destructive hover:text-destructive"
          onClick={() => setConfirm("cancel")}
        >
          <XCircle className="size-3.5" />
          Batalkan
        </Button>
      ) : null}

      <ConfirmSubmitDialog
        purchaseNumber={purchase.purchaseNumber}
        open={confirm === "submit"}
        onOpenChange={(open) => setConfirm(open ? "submit" : null)}
        purchaseId={purchase.id}
      />
      <ConfirmCancelDialog
        purchaseNumber={purchase.purchaseNumber}
        open={confirm === "cancel"}
        onOpenChange={(open) => setConfirm(open ? "cancel" : null)}
        purchaseId={purchase.id}
      />
      <ReceiveDialog
        purchase={purchase}
        open={receiveOpen}
        onOpenChange={setReceiveOpen}
      />
    </div>
  );
}

function ConfirmSubmitDialog({
  purchaseId,
  purchaseNumber,
  open,
  onOpenChange,
}: {
  purchaseId: string;
  purchaseNumber: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(submitPurchaseAction, undefined);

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
          <AlertDialogTitle>Kirim pesanan ini?</AlertDialogTitle>
          <AlertDialogDescription>
            {purchaseNumber} akan ditandai sebagai pesanan ke pemasok.
            Pengiriman barang belum mengubah stok — stok hanya bertambah saat
            penerimaan dicatat.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <form action={formAction}>
          <input type="hidden" name="purchaseId" value={purchaseId} />
          <AlertDialogFooter>
            <AlertDialogCancel type="button">Kembali</AlertDialogCancel>
            <SubmitButton size="sm" pendingText="Mengirim…">
              Kirim Pesanan
            </SubmitButton>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ConfirmCancelDialog({
  purchaseId,
  purchaseNumber,
  open,
  onOpenChange,
}: {
  purchaseId: string;
  purchaseNumber: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(cancelPurchaseAction, undefined);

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
          <AlertDialogTitle>Batalkan pembelian ini?</AlertDialogTitle>
          <AlertDialogDescription>
            {purchaseNumber} akan ditandai dibatalkan. Pembelian yang sudah
            menerima barang tidak dapat dibatalkan.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <form action={formAction}>
          <input type="hidden" name="purchaseId" value={purchaseId} />
          <AlertDialogFooter>
            <AlertDialogCancel type="button">Kembali</AlertDialogCancel>
            <SubmitButton
              size="sm"
              variant="destructive"
              pendingText="Membatalkan…"
            >
              Batalkan Pembelian
            </SubmitButton>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ReceiveDialog({
  purchase,
  open,
  onOpenChange,
}: {
  purchase: PurchaseDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [lines, setLines] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());

  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(receivePurchaseAction, undefined);

  useActionFeedback(state, {
    onSuccess: () => {
      setLines({});
      setNote("");
      setRequestId(crypto.randomUUID());
      onOpenChange(false);
      router.refresh();
    },
  });

  const receivableItems = useMemo(
    () => purchase.items.filter((item) => item.remainingBaseQuantity > 0),
    [purchase.items],
  );

  const validLines = useMemo(
    () =>
      receivableItems
        .map((item) => ({
          item,
          quantity: Number(lines[item.id] ?? 0),
        }))
        .filter((entry) => entry.quantity > 0),
    [receivableItems, lines],
  );

  const overReceive = useMemo(() => {
    return validLines.some((entry) => {
      const enteredBase = entry.quantity * entry.item.conversionFactorSnapshot;
      return enteredBase - entry.item.remainingBaseQuantity > 1e-9;
    });
  }, [validLines]);

  const itemsJson = JSON.stringify(
    validLines.map((entry) => ({
      purchaseItemId: entry.item.id,
      quantity: entry.quantity,
    })),
  );

  function handleOpenChange(next: boolean) {
    if (next) {
      setRequestId(crypto.randomUUID());
      setLines({});
      setNote("");
    }
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PackageCheck className="size-4 text-primary" />
            Terima Barang — {purchase.purchaseNumber}
          </DialogTitle>
          <DialogDescription>
            Masukkan jumlah yang diterima pada pengiriman ini. Jumlah diisi
            dalam satuan yang dipesan; stok dicatat dalam satuan dasar.
          </DialogDescription>
        </DialogHeader>

        <form action={formAction} className="space-y-4">
          <input type="hidden" name="purchaseId" value={purchase.id} />
          <input type="hidden" name="clientRequestId" value={requestId} />
          <input type="hidden" name="note" value={note} />
          <input type="hidden" name="items" value={itemsJson} />

          <div className="space-y-2">
            {receivableItems.map((item) => {
              const remainingInUnit =
                item.remainingBaseQuantity / item.conversionFactorSnapshot;
              const enteredBasePreview =
                (Number(lines[item.id] ?? 0) || 0) *
                item.conversionFactorSnapshot;
              return (
                <div
                  key={item.id}
                  className="rounded-lg border border-border/60 p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[12px] font-medium">
                        {item.sku} — {item.name}
                      </p>
                      <p className="text-[10.5px] text-muted-foreground">
                        Dipesan{" "}
                        {formatQuantity(
                          item.enteredQuantity,
                          item.unitSnapshot,
                        )}{" "}
                        (= {formatQuantity(item.baseQuantity, item.baseUnit)})
                        {" · "}Diterima{" "}
                        {formatQuantity(
                          item.receivedBaseQuantity,
                          item.baseUnit,
                        )}
                        {" · "}Sisa{" "}
                        {formatQuantity(
                          item.remainingBaseQuantity,
                          item.baseUnit,
                        )}
                        {item.unitSnapshot !== item.baseUnit
                          ? ` (= ${formatQuantity(remainingInUnit, item.unitSnapshot)})`
                          : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="number"
                        min="0"
                        step="0.001"
                        inputMode="decimal"
                        value={lines[item.id] ?? ""}
                        onChange={(event) =>
                          setLines((previous) => ({
                            ...previous,
                            [item.id]: event.target.value,
                          }))
                        }
                        placeholder="0"
                        className="h-9 w-[110px] text-[12px]"
                        aria-label={`Jumlah terima ${item.name}`}
                      />
                      <span className="w-[64px] text-[10.5px] text-muted-foreground">
                        {item.unitSnapshot}
                      </span>
                    </div>
                  </div>
                  {enteredBasePreview > 0 ? (
                    <p className="mt-1 pl-1 text-[10px] text-muted-foreground">
                      = {formatQuantity(enteredBasePreview, item.baseUnit)} ·
                      @ {formatIDR(item.baseUnitPrice)}/{item.baseUnit}
                    </p>
                  ) : null}
                </div>
              );
            })}
            {receivableItems.length === 0 ? (
              <p className="rounded-lg border border-border/60 p-3 text-[12px] text-muted-foreground">
                Semua item sudah diterima lengkap.
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="receipt-note">Catatan penerimaan (opsional)</Label>
            <Textarea
              id="receipt-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Contoh: Kiriman pertama dari supplier…"
              rows={2}
              maxLength={500}
            />
          </div>

          {overReceive ? (
            <p className="text-[11px] font-medium text-destructive">
              Ada jumlah yang melebihi sisa pesanan.
            </p>
          ) : null}

          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleOpenChange(false)}
            >
              Batal
            </Button>
            <SubmitButton
              size="sm"
              pendingText="Mencatat…"
              disabled={validLines.length === 0 || overReceive}
            >
              <CheckCircle2 className="size-3.5" />
              Catat Penerimaan
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
