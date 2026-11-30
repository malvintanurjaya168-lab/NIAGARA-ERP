"use client";

import { useActionState, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { SubmitButton } from "@/components/shared/submit-button";
import { FieldError } from "@/components/shared/field-error";
import {
  createSupplierPaymentAction,
  updateSupplierPaymentAction,
} from "@/lib/actions/supplier-payments";
import type { ActionResult } from "@/lib/errors";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";
import { PAYMENT_METHODS } from "@/lib/constants";
import { formatDate, formatIDR } from "@/lib/format";
import type {
  EligibleReceipt,
  SupplierOption,
} from "@/lib/queries/supplier-payments";

export interface PaymentFormInitial {
  paymentId: string;
  supplierId: string;
  paymentDate: string;
  paymentMethod: string;
  reference: string;
  memo: string;
  pph23ObjectKey?: string | null;
  allocations: { receiptId: string; amount: number }[];
}

const PPH23_NONE = "__NONE__";

export function PaymentForm({
  suppliers,
  receipts,
  supplierId,
  initial,
  pph23Objects = [],
}: {
  suppliers: SupplierOption[];
  receipts: EligibleReceipt[];
  supplierId: string;
  initial?: PaymentFormInitial;
  pph23Objects?: { value: string; label: string }[];
}) {
  const router = useRouter();
  const [clientRequestId] = useState(() => crypto.randomUUID());
  const [pph23ObjectKey, setPph23ObjectKey] = useState(
    initial?.pph23ObjectKey ?? "",
  );
  const action = initial ? updateSupplierPaymentAction : createSupplierPaymentAction;

  const [allocations, setAllocations] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const row of initial?.allocations ?? []) {
      map[row.receiptId] = String(row.amount);
    }
    return map;
  });

  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(action, undefined);

  useActionFeedback(state, {
    onSuccess: () => {
      if (state?.ok && state.id) router.push(`/supplier-payments/${state.id}`);
      else if (state?.ok) router.push("/supplier-payments");
      else router.refresh();
    },
  });

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;

  const allocationRows = useMemo(
    () =>
      Object.entries(allocations)
        .map(([receiptId, raw]) => ({
          receiptId,
          amount: Number(raw),
          receipt: receipts.find((row) => row.receiptId === receiptId),
        }))
        .filter((row) => Number.isFinite(row.amount) && row.amount > 0),
    [allocations, receipts],
  );

  const totalAllocated = allocationRows.reduce(
    (sum, row) => sum + row.amount,
    0,
  );

  const setAmount = (receiptId: string, value: string) => {
    setAllocations((prev) => {
      const next = { ...prev };
      if (value.trim() === "" || Number(value) <= 0) delete next[receiptId];
      else next[receiptId] = value;
      return next;
    });
  };

  const allocationsJson = JSON.stringify(
    allocationRows.map(({ receiptId, amount }) => ({ receiptId, amount })),
  );

  return (
    <form action={formAction} className="space-y-4">
      {initial ? (
        <input type="hidden" name="paymentId" value={initial.paymentId} />
      ) : null}
      {!initial ? (
        <input type="hidden" name="clientRequestId" value={clientRequestId} />
      ) : null}
      <input type="hidden" name="allocations" value={allocationsJson} />
      <input
        type="hidden"
        name="pph23ObjectKey"
        value={pph23ObjectKey}
      />

      <SectionCard
        title="Detail Pembayaran"
        description="Pilih pemasok, tanggal, dan metode pembayaran."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="supplierId">Pemasok</Label>
            <Select
              name="supplierId"
              value={supplierId}
              disabled={Boolean(initial)}
              onValueChange={(value) => {
                if (initial) return;
                const params = new URLSearchParams(window.location.search);
                params.set("supplier", value);
                router.push(`?${params.toString()}`);
              }}
              required
            >
              <SelectTrigger id="supplierId" className="h-9">
                <SelectValue placeholder="Pilih pemasok…" />
              </SelectTrigger>
              <SelectContent>
                {suppliers.map((supplier) => (
                  <SelectItem key={supplier.id} value={supplier.id}>
                    {supplier.name}
                    {supplier.code ? ` (${supplier.code})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError messages={fieldErrors?.supplierId} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="paymentDate">Tanggal Pembayaran</Label>
            <Input
              id="paymentDate"
              name="paymentDate"
              type="date"
              required
              defaultValue={initial?.paymentDate}
              className="h-9"
            />
            <FieldError messages={fieldErrors?.paymentDate} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="paymentMethod">Metode Pembayaran</Label>
            <Select name="paymentMethod" defaultValue={initial?.paymentMethod ?? "BANK_TRANSFER"}>
              <SelectTrigger id="paymentMethod" className="h-9">
                <SelectValue placeholder="Pilih metode…" />
              </SelectTrigger>
              <SelectContent>
                {PAYMENT_METHODS.map((method) => (
                  <SelectItem key={method.value} value={method.value}>
                    {method.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError messages={fieldErrors?.paymentMethod} />
          </div>

          {pph23Objects.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="pph23ObjectKey">Objek PPh 23 (opsional)</Label>
              <Select
                value={pph23ObjectKey || PPH23_NONE}
                onValueChange={(value) =>
                  setPph23ObjectKey(value === PPH23_NONE ? "" : value)
                }
              >
                <SelectTrigger id="pph23ObjectKey" className="h-9">
                  <SelectValue placeholder="Tidak dikenakan PPh 23" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={PPH23_NONE}>Tidak dikenakan PPh 23</SelectItem>
                  {pph23Objects.map((object) => (
                    <SelectItem key={object.value} value={object.value}>
                      {object.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                Pemotongan dihitung saat pembayaran diposting. Penerima tanpa NPWP dikenakan tarif ganda.
              </p>
              <FieldError messages={fieldErrors?.pph23ObjectKey} />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="reference">Referensi</Label>
            <Input
              id="reference"
              name="reference"
              maxLength={100}
              defaultValue={initial?.reference}
              placeholder="No. transfer / bukti bayar (opsional)"
              className="h-9"
            />
            <FieldError messages={fieldErrors?.reference} />
          </div>
        </div>

        <div className="mt-4 space-y-1.5">
          <Label htmlFor="memo">Memo</Label>
          <Input
            id="memo"
            name="memo"
            maxLength={500}
            defaultValue={initial?.memo}
            placeholder="Catatan tambahan (opsional)"
            className="h-9"
          />
          <FieldError messages={fieldErrors?.memo} />
        </div>
      </SectionCard>

      <SectionCard
        title="Alokasi ke Penerimaan"
        description="Isi jumlah pembayaran per penerimaan. Total alokasi menjadi jumlah pembayaran."
      >
        {!supplierId ? (
          <p className="py-6 text-center text-[13px] text-muted-foreground">
            Pilih pemasok terlebih dahulu untuk melihat penerimaan yang dapat dibayar.
          </p>
        ) : receipts.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-muted-foreground">
            Pemasok ini belum memiliki penerimaan tercatat.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Penerimaan</TableHead>
                    <TableHead>PO</TableHead>
                    <TableHead>Tanggal Terima</TableHead>
                    <TableHead className="text-right">Tagihan</TableHead>
                    <TableHead className="text-right">Terbayar</TableHead>
                    <TableHead className="text-right">Sisa</TableHead>
                    <TableHead className="w-[160px] text-right">Bayar</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {receipts.map((receipt) => {
                    const allocated = Number(allocations[receipt.receiptId] ?? 0);
                    const over = allocated > receipt.outstanding && allocated > 0;
                    return (
                      <TableRow key={receipt.receiptId} className={over ? "bg-rose-500/5" : undefined}>
                        <TableCell className="font-medium text-[12px]">
                          {receipt.receiptNumber}
                          {!receipt.eligible && receipt.ineligibleReason ? (
                            <span className="mt-0.5 flex items-center gap-1 text-[10px] text-amber-600">
                              <AlertTriangle className="size-3" />
                              {receipt.ineligibleReason}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-[12px] text-muted-foreground">
                          {receipt.purchaseNumber}
                        </TableCell>
                        <TableCell className="text-[12px] text-muted-foreground">
                          {formatDate(receipt.receivedAt)}
                        </TableCell>
                        <TableCell className="text-right text-[12px] tabular-nums">
                          {formatIDR(receipt.payableAmount)}
                        </TableCell>
                        <TableCell className="text-right text-[12px] tabular-nums text-muted-foreground">
                          {formatIDR(receipt.paidAmount)}
                        </TableCell>
                        <TableCell className="text-right text-[12px] font-medium tabular-nums">
                          {formatIDR(receipt.outstanding)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={allocations[receipt.receiptId] ?? ""}
                            onChange={(event) =>
                              setAmount(receipt.receiptId, event.target.value)
                            }
                            disabled={!receipt.eligible}
                            placeholder="0"
                            className={`ml-auto h-8 w-[130px] text-right text-[12px] ${over ? "border-rose-500" : ""}`}
                            aria-label={`Jumlah bayar ${receipt.receiptNumber}`}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <div className="mt-3 flex items-center justify-between border-t pt-3">
              <span className="text-[12px] text-muted-foreground">
                {allocationRows.length} penerimaan dialokasikan
              </span>
              <span className="text-[14px] font-semibold tabular-nums">
                Total: {formatIDR(totalAllocated)}
              </span>
            </div>
            <FieldError messages={fieldErrors?.allocations} />
          </>
        )}
      </SectionCard>

      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Batal
        </Button>
        <SubmitButton disabled={!supplierId || allocationRows.length === 0}>
          {initial ? "Simpan Perubahan" : "Buat Draft"}
        </SubmitButton>
      </div>
    </form>
  );
}
