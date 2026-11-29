"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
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
import { SectionCard } from "@/components/shared/section-card";
import { SubmitButton } from "@/components/shared/submit-button";
import { FieldError } from "@/components/shared/field-error";
import {
  createExpenseAction,
  updateExpenseAction,
} from "@/lib/actions/expenses";
import type { ActionResult } from "@/lib/errors";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";
import { PAYMENT_METHODS } from "@/lib/constants";

export interface ExpenseFormInitial {
  expenseId: string;
  expenseAccountId: string;
  expenseDate: string;
  amount: number;
  description: string;
  reference: string;
  memo: string;
  paymentMethod: string;
  partnerId?: string | null;
  pph23ObjectKey?: string | null;
}

const PPH23_NONE = "__NONE__";

export function ExpenseForm({
  accounts,
  suppliers = [],
  pph23Objects = [],
  initial,
}: {
  accounts: { id: string; code: string; name: string }[];
  suppliers?: { id: string; name: string; code: string | null }[];
  pph23Objects?: { value: string; label: string }[];
  initial?: ExpenseFormInitial;
}) {
  const router = useRouter();
  const [clientRequestId] = useState(() => crypto.randomUUID());
  const [pph23ObjectKey, setPph23ObjectKey] = useState(
    initial?.pph23ObjectKey ?? "",
  );
  const action = initial ? updateExpenseAction : createExpenseAction;

  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(action, undefined);

  useActionFeedback(state, {
    onSuccess: () => {
      if (state?.ok && state.id) router.push(`/expenses/${state.id}`);
      else if (state?.ok) router.push("/expenses");
      else router.refresh();
    },
  });

  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={formAction} className="space-y-4">
      {initial ? <input type="hidden" name="expenseId" value={initial.expenseId} /> : null}
      {!initial ? (
        <input type="hidden" name="clientRequestId" value={clientRequestId} />
      ) : null}
      <input type="hidden" name="pph23ObjectKey" value={pph23ObjectKey} />

      <SectionCard
        title="Detail Pengeluaran"
        description="Pilih akun beban, tanggal, jumlah, dan metode pembayaran."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="expenseAccountId">Akun Beban</Label>
            <Select name="expenseAccountId" defaultValue={initial?.expenseAccountId} required>
              <SelectTrigger id="expenseAccountId" className="h-9">
                <SelectValue placeholder="Pilih akun beban…" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((account) => (
                  <SelectItem key={account.id} value={account.id}>
                    {account.code} — {account.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError messages={fieldErrors?.expenseAccountId} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="expenseDate">Tanggal</Label>
            <Input
              id="expenseDate"
              name="expenseDate"
              type="date"
              required
              defaultValue={initial?.expenseDate}
              className="h-9"
            />
            <FieldError messages={fieldErrors?.expenseDate} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="amount">Jumlah (IDR)</Label>
            <Input
              id="amount"
              name="amount"
              type="number"
              min="0.01"
              step="0.01"
              required
              defaultValue={initial?.amount}
              className="h-9"
            />
            <FieldError messages={fieldErrors?.amount} />
          </div>

          {suppliers.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="partnerId">Mitra Penerima (opsional)</Label>
              <Select
                name="partnerId"
                defaultValue={initial?.partnerId ?? "none"}
              >
                <SelectTrigger id="partnerId" className="h-9">
                  <SelectValue placeholder="Tanpa mitra" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Tanpa mitra</SelectItem>
                  {suppliers.map((supplier) => (
                    <SelectItem key={supplier.id} value={supplier.id}>
                      {supplier.name}
                      {supplier.code ? ` (${supplier.code})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError messages={fieldErrors?.partnerId} />
            </div>
          )}

          {pph23Objects.length > 0 && suppliers.length > 0 && (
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
                Wajib memilih mitra penerima. Penerima tanpa NPWP dikenakan tarif ganda.
              </p>
              <FieldError messages={fieldErrors?.pph23ObjectKey} />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="paymentMethod">Metode Pembayaran</Label>
            <Select name="paymentMethod" defaultValue={initial?.paymentMethod ?? "CASH"}>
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
        </div>

        <div className="mt-4 space-y-1.5">
          <Label htmlFor="description">Deskripsi</Label>
          <Input
            id="description"
            name="description"
            required
            maxLength={500}
            defaultValue={initial?.description}
            placeholder="mis. Biaya operasional, pembelian ATK…"
            className="h-9"
          />
          <FieldError messages={fieldErrors?.description} />
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="reference">Referensi</Label>
            <Input
              id="reference"
              name="reference"
              maxLength={100}
              defaultValue={initial?.reference}
              placeholder="Nomor bukti / invoice (opsional)"
              className="h-9"
            />
            <FieldError messages={fieldErrors?.reference} />
          </div>
          <div className="space-y-1.5">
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
        </div>
      </SectionCard>

      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Batal
        </Button>
        <SubmitButton>
          {initial ? "Simpan Perubahan" : "Buat Draft"}
        </SubmitButton>
      </div>
    </form>
  );
}
