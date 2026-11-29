"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  postSupplierPaymentAction,
  voidSupplierPaymentAction,
  cancelSupplierPaymentAction,
} from "@/lib/actions/supplier-payments";
import type { ActionResult } from "@/lib/errors";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";

function usePaymentAction(
  action: (state: ActionResult | undefined, fd: FormData) => Promise<ActionResult>,
  onDone?: () => void,
) {
  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(action, undefined);
  useActionFeedback(state, { onSuccess: onDone });
  return { state, formAction };
}

export function PaymentPostButton({ paymentId }: { paymentId: string }) {
  const router = useRouter();
  const { formAction } = usePaymentAction(postSupplierPaymentAction, () =>
    router.refresh(),
  );
  return (
    <form action={formAction}>
      <input type="hidden" name="paymentId" value={paymentId} />
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button size="sm">Posting ke Jurnal</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Posting pembayaran?</AlertDialogTitle>
            <AlertDialogDescription>
              Utang usaha akan didebit per penerimaan dan kas/bank dikredit.
              Sisa tagihan tiap penerimaan akan dihitung ulang saat posting.
              Lanjutkan?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button type="submit" size="sm">Ya, Posting</Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}

export function PaymentVoidButton({ paymentId }: { paymentId: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const { state, formAction } = usePaymentAction(voidSupplierPaymentAction, () => {
    setOpen(false);
    router.refresh();
  });

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button size="sm" variant="destructive">Void</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="paymentId" value={paymentId} />
          <AlertDialogHeader>
            <AlertDialogTitle>Void pembayaran?</AlertDialogTitle>
            <AlertDialogDescription>
              Jurnal pembayaran akan dibalik secara tepat dan sisa tagihan
              penerimaan terkait akan dipulihkan. Tindakan ini tidak dapat
              dibatalkan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="void-reason">Alasan void</Label>
            <Input
              id="void-reason"
              name="reason"
              required
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Wajib diisi…"
              className="h-9"
            />
          </div>
          {state && !state.ok ? (
            <p className="text-[11px] font-medium text-destructive">{state.error}</p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button type="submit" size="sm" variant="destructive" disabled={!reason.trim()}>
                Ya, Void
              </Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function PaymentCancelButton({ paymentId }: { paymentId: string }) {
  const router = useRouter();
  const { formAction } = usePaymentAction(cancelSupplierPaymentAction, () =>
    router.refresh(),
  );
  return (
    <form action={formAction}>
      <input type="hidden" name="paymentId" value={paymentId} />
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button size="sm" variant="outline">Batalkan Draft</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Batalkan draft?</AlertDialogTitle>
            <AlertDialogDescription>
              Draft akan ditandai dibatalkan dan tidak memengaruhi tagihan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Kembali</AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button type="submit" size="sm" variant="outline">Ya, Batalkan</Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
