"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  cancelOpnameAction,
  postOpnameAction,
  startOpnameCountingAction,
  submitOpnameForReviewAction,
  updateOpnameCountsAction,
} from "@/lib/actions/stock-opname";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";
import type { OpnameLineRow } from "@/lib/queries/stock-opname";
import { formatQuantity } from "@/lib/format";

interface OpnameWorkflowProps {
  sessionId: string;
  status: string;
  editable: boolean;
  canCount: boolean;
  canPost: boolean;
  lines: OpnameLineRow[];
}

export function OpnameWorkflow({
  sessionId,
  status,
  editable,
  canCount,
  canPost,
  lines,
}: OpnameWorkflowProps) {
  const router = useRouter();
  const [counts, setCounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      lines.map((line) => [
        line.id,
        line.countedQuantity === null ? "" : String(line.countedQuantity),
      ]),
    ),
  );

  const refresh = { onSuccess: () => router.refresh() };

  const [startState, startAction, startPending] = useActionState(
    startOpnameCountingAction,
    undefined,
  );
  const [saveState, saveAction, savePending] = useActionState(
    updateOpnameCountsAction,
    undefined,
  );
  const [submitState, submitAction, submitPending] = useActionState(
    submitOpnameForReviewAction,
    undefined,
  );
  const [postState, postAction, postPending] = useActionState(
    postOpnameAction,
    undefined,
  );
  const [cancelState, cancelAction, cancelPending] = useActionState(
    cancelOpnameAction,
    undefined,
  );

  useActionFeedback(startState, refresh);
  useActionFeedback(saveState, refresh);
  useActionFeedback(submitState, refresh);
  useActionFeedback(postState, refresh);
  useActionFeedback(cancelState, refresh);

  const pending =
    startPending || savePending || submitPending || postPending || cancelPending;

  function sessionFormData(): FormData {
    const fd = new FormData();
    fd.set("sessionId", sessionId);
    return fd;
  }

  function saveCounts() {
    const fd = sessionFormData();
    fd.set(
      "counts",
      JSON.stringify(
        lines
          .filter(
            (line) => counts[line.id] !== undefined && counts[line.id] !== "",
          )
          .map((line) => ({
            lineId: line.id,
            countedQuantity: Number(counts[line.id]),
          })),
      ),
    );
    saveAction(fd);
  }

  if (status === "DRAFT") {
    return canCount ? (
      <div className="space-y-3">
        <p className="text-[12px] text-muted-foreground">
          Memulai penghitungan akan mengambil snapshot stok sistem untuk semua
          produk di gudang ini dan mengunci gudang terhadap mutasi stok.
        </p>
        <div className="flex items-center gap-2">
          <form action={startAction}>
            <input type="hidden" name="sessionId" value={sessionId} />
            <Button type="submit" size="sm" disabled={pending}>
              {startPending ? "Memulai…" : "Mulai Penghitungan"}
            </Button>
          </form>
          <form action={cancelAction} className="ml-auto">
            <input type="hidden" name="sessionId" value={sessionId} />
            <Button
              type="submit"
              size="sm"
              variant="ghost"
              className="text-rose-600 hover:text-rose-700"
              disabled={pending}
            >
              {cancelPending ? "Membatalkan…" : "Batalkan Sesi"}
            </Button>
          </form>
        </div>
      </div>
    ) : (
      <p className="text-[12px] text-muted-foreground">
        Sesi masih dalam status draft. Stok sistem belum dihitung.
      </p>
    );
  }

  if (lines.length === 0) {
    return (
      <p className="text-[12px] text-muted-foreground">
        Sesi ini tidak memiliki baris produk.
      </p>
    );
  }

  const filledCounts = lines.filter(
    (line) => counts[line.id] !== undefined && counts[line.id] !== "",
  ).length;
  const allCounted = filledCounts === lines.length;

  function varianceOf(line: OpnameLineRow): number | null {
    const raw = counts[line.id];
    if (raw === undefined || raw === "") return line.variance;
    const value = Number(raw);
    if (!Number.isFinite(value)) return null;
    return value - line.expectedQuantity;
  }

  return (
    <div className="space-y-4">
      {editable ? (
        <p className="rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-[11.5px] text-sky-700">
          Gudang terkunci: penjualan, pembelian, transfer, dan penyesuaian stok
          ditolak selama status {status === "COUNTING" ? "Penghitungan" : "Review"}.
        </p>
      ) : null}

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Produk</TableHead>
              <TableHead className="text-right">Stok Sistem</TableHead>
              <TableHead className="text-right">Hitungan Fisik</TableHead>
              <TableHead className="text-right">Selisih</TableHead>
              {status === "REVIEW" || status === "POSTED" ? (
                <TableHead>Oleh</TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => {
              const variance = varianceOf(line);
              return (
                <TableRow key={line.id}>
                  <TableCell className="max-w-[240px]">
                    <span className="block truncate text-[12px] font-medium">
                      {line.name}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {line.sku}
                    </span>
                  </TableCell>
                  <TableCell className="text-right text-[12px] tabular-nums">
                    {formatQuantity(line.expectedQuantity, line.unit)}
                  </TableCell>
                  <TableCell className="text-right">
                    {editable ? (
                      <Input
                        type="number"
                        min={0}
                        step="0.001"
                        inputMode="decimal"
                        value={counts[line.id] ?? ""}
                        onChange={(event) =>
                          setCounts((prev) => ({
                            ...prev,
                            [line.id]: event.target.value,
                          }))
                        }
                        className="ml-auto h-8 w-28 text-right text-[12px] tabular-nums"
                        aria-label={`Jumlah hitung ${line.name}`}
                      />
                    ) : (
                      <span className="text-[12px] tabular-nums">
                        {line.countedQuantity === null
                          ? "—"
                          : formatQuantity(line.countedQuantity, line.unit)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell
                    className={`text-right text-[12px] font-medium tabular-nums ${
                      variance === null
                        ? "text-muted-foreground"
                        : variance > 0
                          ? "text-emerald-600"
                          : variance < 0
                            ? "text-rose-600"
                            : "text-muted-foreground"
                    }`}
                  >
                    {variance === null
                      ? "—"
                      : `${variance > 0 ? "+" : variance < 0 ? "−" : ""}${formatQuantity(Math.abs(variance), line.unit)}`}
                  </TableCell>
                  {status === "REVIEW" || status === "POSTED" ? (
                    <TableCell className="text-[11px] text-muted-foreground">
                      {line.countedBy ?? "—"}
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {editable ? (
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={saveCounts}
              disabled={pending || filledCounts === 0}
            >
              {savePending
                ? "Menyimpan…"
                : `Simpan Hitungan (${filledCounts}/${lines.length})`}
            </Button>

            {status === "COUNTING" ? (
              <form action={submitAction}>
                <input type="hidden" name="sessionId" value={sessionId} />
                <Button
                  type="submit"
                  size="sm"
                  disabled={pending || !allCounted}
                  title={
                    allCounted
                      ? "Ajukan untuk review"
                      : "Semua produk harus memiliki jumlah hitung tersimpan"
                  }
                >
                  {submitPending ? "Mengirim…" : "Ajukan Review"}
                </Button>
              </form>
            ) : null}
          </>
        ) : null}

        {status === "REVIEW" && canPost ? (
          <form
            action={postAction}
            onSubmit={(event) => {
              if (
                !window.confirm(
                  "Posting akan menyesuaikan stok sesuai selisih hitungan dan tidak dapat dibatalkan. Lanjutkan?",
                )
              ) {
                event.preventDefault();
              }
            }}
          >
            <input type="hidden" name="sessionId" value={sessionId} />
            <Button type="submit" size="sm" disabled={pending}>
              {postPending ? "Memposting…" : "Posting ke Stok"}
            </Button>
          </form>
        ) : null}

        {canCount &&
        (status === "COUNTING" || status === "REVIEW") ? (
          <form action={cancelAction} className="ml-auto">
            <input type="hidden" name="sessionId" value={sessionId} />
            <Button
              type="submit"
              size="sm"
              variant="ghost"
              className="text-rose-600 hover:text-rose-700"
              disabled={pending}
            >
              {cancelPending ? "Membatalkan…" : "Batalkan Sesi"}
            </Button>
          </form>
        ) : null}
      </div>

      {status === "REVIEW" && !allCounted ? (
        <p className="text-[11px] text-amber-600">
          {filledCounts}/{lines.length} produk memiliki jumlah hitung tersimpan.
        </p>
      ) : null}
      {status === "POSTED" ? (
        <p className="text-[11.5px] text-muted-foreground">
          Sesi ini sudah diposting. Penyesuaian stok tercatat sebagai mutasi
          ADJUSTMENT dengan referensi stock opname.
        </p>
      ) : null}
      {status === "CANCELLED" ? (
        <p className="text-[11.5px] text-muted-foreground">
          Sesi ini dibatalkan tanpa mengubah stok.
        </p>
      ) : null}
    </div>
  );
}
