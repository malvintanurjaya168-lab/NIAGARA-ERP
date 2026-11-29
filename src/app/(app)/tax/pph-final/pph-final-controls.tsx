"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { postPphFinalAssessmentAction, voidTaxAssessmentAction } from "@/lib/actions/tax";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function Status({ state }: { state: { ok: boolean; message?: string; error?: string } | undefined }) {
  if (!state) return null;
  return (
    <span className={`text-sm ${state.ok ? "text-green-700" : "text-red-600"}`}>
      {state.ok ? state.message : state.error}
    </span>
  );
}

export function AssessButton({ period, disabled }: { period: string; disabled?: boolean }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(postPphFinalAssessmentAction, undefined);
  return (
    <form
      action={async (fd) => {
        await formAction(fd);
        router.refresh();
      }}
      className="flex flex-wrap items-center gap-3"
    >
      <input type="hidden" name="period" value={period} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="eligibilityConfirmed" />
        Saya mengonfirmasi kelayakan subjek PPh Final periode ini
      </label>
      <Input name="eligibilityNote" placeholder="Catatan konfirmasi (wajib jika review)" className="h-8 w-56 text-xs" />
      <Button type="submit" disabled={disabled || pending}>
        {pending ? "Memproses…" : `Posting PPh Final ${period}`}
      </Button>
      <Status state={state} />
    </form>
  );
}

export function VoidAssessmentButton({ assessmentId }: { assessmentId: string }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(voidTaxAssessmentAction, undefined);
  return (
    <form
      action={async (fd) => {
        fd.set("assessmentId", assessmentId);
        await formAction(fd);
        router.refresh();
      }}
      className="flex items-center gap-2"
    >
      <Input name="reason" required minLength={3} placeholder="Alasan pembatalan" className="h-8 w-44 text-xs" />
      <Button type="submit" size="sm" variant="destructive" disabled={pending}>
        {pending ? "…" : "Void"}
      </Button>
      {state && !state.ok && <span className="text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
