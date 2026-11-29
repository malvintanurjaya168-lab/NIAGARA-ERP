"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { postTaxSettlementAction } from "@/lib/actions/tax";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const inputClass = "rounded-md border bg-background px-2 py-1.5 text-sm";

export function SettlementForm({
  period, accounts,
}: {
  period: string;
  accounts: { id: string; code: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message?: string; error?: string } | null>(null);
  // One idempotency key per submission attempt: retries and repeated submits
  // reuse it (the server returns the existing settlement), while a new
  // intentional payment gets a fresh key only after a confirmed success.
  const requestId = useRef(crypto.randomUUID());

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    const fd = new FormData(e.currentTarget);
    fd.set("clientRequestId", requestId.current);
    try {
      const res = await postTaxSettlementAction(undefined, fd);
      setFeedback(res);
      if (res.ok) {
        requestId.current = crypto.randomUUID();
        router.refresh();
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <div>
        <Label>Jenis pajak</Label>
        <select name="taxType" className={inputClass}>
          <option value="PPH_FINAL">PPh Final</option>
          <option value="PPH21">PPh 21</option>
          <option value="PPH23">PPh 23</option>
          <option value="PPN">PPN</option>
        </select>
      </div>
      <div><Label>Periode</Label><Input name="period" defaultValue={period} pattern="\d{4}-\d{2}" required className="w-28" /></div>
      <div><Label>Jumlah</Label><Input name="amount" type="number" min="1" step="0.01" required className="w-36" /></div>
      <div><Label>Tanggal bayar</Label><Input name="paidAt" type="date" required className="w-36" /></div>
      <div><Label>Kode billing</Label><Input name="billingCode" className="w-36" /></div>
      <div><Label>Bukti</Label><Input name="evidenceRef" className="w-36" /></div>
      <div>
        <Label>Akun kas/bank</Label>
        <select name="cashAccountId" required className={inputClass}>
          <option value="">— pilih —</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
        </select>
      </div>
      <Button type="submit" disabled={pending}>{pending ? "…" : "Catat pelunasan"}</Button>
      {feedback && (
        <span className={`text-sm ${feedback.ok ? "text-green-700" : "text-red-600"}`}>
          {feedback.ok ? feedback.message : feedback.error}
        </span>
      )}
    </form>
  );
}
