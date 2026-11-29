"use client";

import { useActionState, useState } from "react";
import { CheckCircle2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { saveFinancialNoteAction } from "@/lib/actions/financial-statements";
import { formatIDR } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface CalkNoteData {
  sectionKey: string;
  title: string;
  content: string;
  updatedAt: string | null;
  updatedByName: string | null;
}

export interface CalkDisclosureData {
  sectionKey: string;
  balances: { label: string; code: string; name: string; balance: number }[];
  total: number;
  unavailable: string | null;
}

function NoteForm({
  note,
  canManage,
}: {
  note: CalkNoteData;
  canManage: boolean;
}) {
  const [state, formAction, pending] = useActionState(saveFinancialNoteAction, undefined);
  const [editing, setEditing] = useState(false);

  if (!canManage) {
    return note.content ? (
      <p className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-foreground/90">
        {note.content}
      </p>
    ) : (
      <p className="text-[12px] italic text-muted-foreground">
        Belum ada narasi untuk bagian ini.
      </p>
    );
  }

  if (!editing) {
    return (
      <div>
        {note.content ? (
          <p className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-foreground/90">
            {note.content}
          </p>
        ) : (
          <p className="text-[12px] italic text-muted-foreground">
            Belum ada narasi — klik untuk menambahkan catatan.
          </p>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-2 gap-1.5 text-[11px]"
          onClick={() => setEditing(true)}
        >
          <Pencil className="size-3" />
          {note.content ? "Edit" : "Tambah catatan"}
        </Button>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="sectionKey" value={note.sectionKey} />
      <input type="hidden" name="title" value={note.title} />
      <Textarea
        name="content"
        defaultValue={note.content}
        rows={5}
        placeholder="Tuliskan kebijakan akuntansi atau keterangan untuk bagian ini…"
        className="text-[12.5px]"
      />
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending} className="h-8 text-[12px]">
          {pending ? "Menyimpan…" : "Simpan"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 text-[12px]"
          onClick={() => setEditing(false)}
        >
          Batal
        </Button>
        {state?.ok ? (
          <span className="flex items-center gap-1 text-[11px] text-emerald-600">
            <CheckCircle2 className="size-3.5" /> {state.message}
          </span>
        ) : state && !state.ok ? (
          <span className="text-[11px] text-rose-600">{state.error}</span>
        ) : null}
      </div>
    </form>
  );
}

export function CalkEditor({
  sections,
  disclosures,
  notes,
  canManage,
}: {
  sections: { key: string; title: string }[];
  disclosures: Record<string, CalkDisclosureData>;
  notes: CalkNoteData[];
  canManage: boolean;
}) {
  const noteByKey = new Map(notes.map((n) => [n.sectionKey, n]));

  return (
    <div className="space-y-4">
      {sections.map((section) => {
        const note = noteByKey.get(section.key) ?? {
          sectionKey: section.key,
          title: section.title,
          content: "",
          updatedAt: null,
          updatedByName: null,
        };
        const disclosure = disclosures[section.key];

        return (
          <div
            key={section.key}
            className="rounded-xl border border-border/70 bg-card p-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[13px] font-semibold">{section.title}</h3>
              {note.updatedAt ? (
                <p className="text-[10px] text-muted-foreground">
                  Terakhir diubah {new Date(note.updatedAt).toLocaleDateString("id-ID")}
                  {note.updatedByName ? ` oleh ${note.updatedByName}` : ""}
                </p>
              ) : null}
            </div>

            {disclosure && disclosure.balances.length > 0 ? (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left">
                  <tbody>
                    {disclosure.balances.map((b, i) => (
                      <tr
                        key={`${b.code}-${i}`}
                        className={cn(
                          "border-b border-border/40 last:border-0",
                          i === 0 && "border-t border-border/40",
                        )}
                      >
                        <td className="py-1.5 pr-3 font-mono text-[11px] text-muted-foreground">
                          {b.code}
                        </td>
                        <td className="py-1.5 pr-3 text-[12px]">{b.name}</td>
                        <td className="py-1.5 text-right text-[12px] tabular-nums">
                          {formatIDR(b.balance)}
                        </td>
                      </tr>
                    ))}
                    <tr className="border-t border-border/70">
                      <td className="py-1.5 pr-3" />
                      <td className="py-1.5 pr-3 text-[12px] font-semibold">
                        Total {disclosure.balances[0]?.label ?? ""}
                      </td>
                      <td className="py-1.5 text-right text-[12px] font-semibold tabular-nums">
                        {formatIDR(disclosure.total)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : disclosure?.unavailable ? (
              <p className="mt-3 rounded-lg bg-muted/50 px-3 py-2 text-[11.5px] italic text-muted-foreground">
                {disclosure.unavailable}
              </p>
            ) : null}

            <div className="mt-3 border-t border-border/50 pt-3">
              <NoteForm note={note} canManage={canManage} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
