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
  postOpeningBalanceAction,
  voidOpeningBalanceAction,
  cancelOpeningBalanceAction,
} from "@/lib/actions/opening-balances";
import type { ActionResult } from "@/lib/errors";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";

function useBalanceAction(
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

export function BalancePostButton({ balanceId }: { balanceId: string }) {
  const router = useRouter();
  const { formAction } = useBalanceAction(postOpeningBalanceAction, () =>
    router.refresh(),
  );
  return (
    <form action={formAction}>
      <input type="hidden" name="balanceId" value={balanceId} />
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button size="sm">Posting ke Jurnal</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Posting saldo awal?</AlertDialogTitle>
            <AlertDialogDescription>
              Jurnal akan dibuat pada tanggal efektif saldo awal dan menjadi
              bagian dari neraca saldo serta buku besar. Jurnal yang sudah
              diposting tidak dapat diubah — koreksi hanya melalui void.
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

export function BalanceVoidButton({ balanceId }: { balanceId: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const { state, formAction } = useBalanceAction(voidOpeningBalanceAction, () => {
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
          <input type="hidden" name="balanceId" value={balanceId} />
          <AlertDialogHeader>
            <AlertDialogTitle>Void saldo awal?</AlertDialogTitle>
            <AlertDialogDescription>
              Jurnal saldo awal akan dibalik secara tepat pada tanggal void.
              Setelah void, saldo awal baru dapat dibuat untuk menggantikannya.
              Tindakan ini tidak dapat dibatalkan.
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

export function BalanceCancelButton({ balanceId }: { balanceId: string }) {
  const router = useRouter();
  const { formAction } = useBalanceAction(cancelOpeningBalanceAction, () =>
    router.refresh(),
  );
  return (
    <form action={formAction}>
      <input type="hidden" name="balanceId" value={balanceId} />
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button size="sm" variant="outline">Batalkan Draft</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Batalkan draft?</AlertDialogTitle>
            <AlertDialogDescription>
              Draft akan ditandai dibatalkan dan tidak memengaruhi jurnal.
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
