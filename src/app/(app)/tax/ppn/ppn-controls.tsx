"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { postPpnAssessmentAction } from "@/lib/actions/tax";
import { Button } from "@/components/ui/button";

function Status({ state }: { state: { ok: boolean; message?: string; error?: string } | undefined }) {
  if (!state) return null;
  return (
    <span className={`text-sm ${state.ok ? "text-green-700" : "text-red-600"}`}>
      {state.ok ? state.message : state.error}
    </span>
  );
}

export function AssessPpnButton({ period, disabled }: { period: string; disabled?: boolean }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(postPpnAssessmentAction, undefined);
  return (
    <form
      action={async (fd) => {
        await formAction(fd);
        router.refresh();
      }}
      className="flex flex-wrap items-center gap-3"
    >
      <input type="hidden" name="period" value={period} />
      <Button type="submit" disabled={disabled || pending}>
        {pending ? "Memproses…" : `Posting Penetapan PPN ${period}`}
      </Button>
      <Status state={state} />
    </form>
  );
}
