"use client";

import { useActionState, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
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
import { FieldError } from "@/components/shared/field-error";
import { SubmitButton } from "@/components/shared/submit-button";
import type { ActionResult } from "@/lib/errors";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";
import { formatIDR } from "@/lib/format";
import type { OpeningBalanceAccountOption } from "@/lib/queries/opening-balances";

interface LineRow {
  accountId: string;
  debit: string;
  credit: string;
}

interface InitialLine {
  accountId: string;
  debit: number;
  credit: number;
}

function num(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function BalanceForm({
  accounts,
  action,
  balanceId,
  initial,
  submitLabel,
}: {
  accounts: OpeningBalanceAccountOption[];
  action: (state: ActionResult | undefined, fd: FormData) => Promise<ActionResult>;
  balanceId?: string;
  initial?: {
    effectiveDate: string;
    memo: string | null;
    lines: InitialLine[];
  };
  submitLabel: string;
}) {
  const router = useRouter();
  const [state, formAction] = useActionState<
    ActionResult | undefined,
    FormData
  >(action, undefined);
  useActionFeedback(state, {
    onSuccess: () => router.push("/accounting/opening-balances"),
  });

  const [effectiveDate, setEffectiveDate] = useState(
    initial?.effectiveDate ?? "",
  );
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [lines, setLines] = useState<LineRow[]>(
    initial?.lines.length
      ? initial.lines.map((line) => ({
          accountId: line.accountId,
          debit: line.debit > 0 ? String(line.debit) : "",
          credit: line.credit > 0 ? String(line.credit) : "",
        }))
      : [{ accountId: "", debit: "", credit: "" }],
  );
  const [clientRequestId] = useState(() => crypto.randomUUID());

  const totals = useMemo(() => {
    let debit = 0;
    let credit = 0;
    for (const line of lines) {
      debit += num(line.debit);
      credit += num(line.credit);
    }
    return { debit, credit, diff: Math.abs(debit - credit) };
  }, [lines]);

  const balanced = totals.diff < 0.005 && totals.debit > 0;
  const fieldErrors = state && !state.ok ? state.fieldErrors : undefined;
  const usedAccounts = new Set(lines.map((line) => line.accountId).filter(Boolean));

  const updateLine = (index: number, patch: Partial<LineRow>) => {
    setLines((prev) =>
      prev.map((line, i) => (i === index ? { ...line, ...patch } : line)),
    );
  };

  const serializedLines = JSON.stringify(
    lines
      .filter((line) => line.accountId)
      .map((line) => ({
        accountId: line.accountId,
        debit: num(line.debit),
        credit: num(line.credit),
      })),
  );

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="lines" value={serializedLines} />
      {balanceId ? (
        <input type="hidden" name="balanceId" value={balanceId} />
      ) : (
        <input type="hidden" name="clientRequestId" value={clientRequestId} />
      )}

      <SectionCard
        title="Informasi Saldo Awal"
        description="Tanggal efektif adalah tanggal cutover akuntansi — jurnal akan tercatat pada tanggal ini. Transaksi operasional harus bertanggal setelah tanggal cutover; jurnal yang sudah ada pada atau sebelum tanggal ini akan menolak posting."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="effectiveDate">Tanggal Efektif</Label>
            <Input
              id="effectiveDate"
              name="effectiveDate"
              type="date"
              required
              value={effectiveDate}
              onChange={(event) => setEffectiveDate(event.target.value)}
            />
            <FieldError messages={fieldErrors?.effectiveDate} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="memo">Memo (opsional)</Label>
            <Input
              id="memo"
              name="memo"
              value={memo}
              onChange={(event) => setMemo(event.target.value)}
              placeholder="Catatan saldo awal…"
              maxLength={500}
            />
            <FieldError messages={fieldErrors?.memo} />
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="Baris Akun"
        description="Setiap akun hanya boleh muncul sekali. Isi salah satu kolom debit atau kredit — saldo awal harus balance sebelum diposting. Akun penyeimbang harus Anda tentukan sendiri."
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Akun</th>
                <th className="w-[160px] py-2 pr-3 text-right font-medium">Debit</th>
                <th className="w-[160px] py-2 pr-3 text-right font-medium">Kredit</th>
                <th className="w-[40px] py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {lines.map((line, index) => (
                <tr key={index} className="border-b border-border/50 last:border-0">
                  <td className="py-2 pr-3">
                    <Select
                      value={line.accountId}
                      onValueChange={(value) => updateLine(index, { accountId: value })}
                    >
                      <SelectTrigger className="h-9 text-[12px]">
                        <SelectValue placeholder="Pilih akun…" />
                      </SelectTrigger>
                      <SelectContent>
                        {accounts.map((account) => (
                          <SelectItem
                            key={account.id}
                            value={account.id}
                            disabled={
                              usedAccounts.has(account.id) &&
                              line.accountId !== account.id
                            }
                          >
                            {account.code} — {account.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="py-2 pr-3">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      value={line.debit}
                      onChange={(event) =>
                        updateLine(index, {
                          debit: event.target.value,
                          credit: event.target.value ? "" : line.credit,
                        })
                      }
                      placeholder="0"
                      className="h-9 text-right text-[12px] tabular-nums"
                    />
                  </td>
                  <td className="py-2 pr-3">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      value={line.credit}
                      onChange={(event) =>
                        updateLine(index, {
                          credit: event.target.value,
                          debit: event.target.value ? "" : line.debit,
                        })
                      }
                      placeholder="0"
                      className="h-9 text-right text-[12px] tabular-nums"
                    />
                  </td>
                  <td className="py-2">
                    {lines.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        onClick={() =>
                          setLines((prev) => prev.filter((_, i) => i !== index))
                        }
                        aria-label="Hapus baris"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-border/70 text-[12px] font-medium">
                <td className="py-2 pr-3">Total</td>
                <td className="py-2 pr-3 text-right tabular-nums">
                  {formatIDR(totals.debit)}
                </td>
                <td className="py-2 pr-3 text-right tabular-nums">
                  {formatIDR(totals.credit)}
                </td>
                <td className="py-2 text-right">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1 text-[11px]"
                    onClick={() =>
                      setLines((prev) => [
                        ...prev,
                        { accountId: "", debit: "", credit: "" },
                      ])
                    }
                  >
                    <Plus className="size-3" />
                    Baris
                  </Button>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p
            className={
              balanced
                ? "text-[11.5px] font-medium text-emerald-600"
                : "text-[11.5px] font-medium text-amber-600"
            }
          >
            {balanced
              ? "Saldo awal balance."
              : totals.debit + totals.credit > 0
                ? `Selisih ${formatIDR(totals.diff)} — saldo awal belum balance.`
                : "Isi minimal satu baris akun."}
          </p>
          <FieldError messages={fieldErrors?.lines} />
        </div>
      </SectionCard>

      {state && !state.ok && !state.fieldErrors ? (
        <p className="text-[12px] font-medium text-destructive">{state.error}</p>
      ) : null}

      <div className="flex items-center gap-2">
        <SubmitButton>{submitLabel}</SubmitButton>
        <Button
          type="button"
          variant="outline"
          onClick={() => router.push("/accounting/opening-balances")}
        >
          Kembali
        </Button>
      </div>
    </form>
  );
}
