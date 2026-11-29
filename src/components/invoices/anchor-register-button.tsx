"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { Anchor } from "lucide-react";
import { Button } from "@/components/ui/button";
import { registerInvoiceAnchorAction } from "@/lib/actions/invoice-anchors";
import { useActionFeedback } from "@/lib/hooks/use-action-feedback";
import type { ActionResult } from "@/lib/errors";

/**
 * Registers one invoice document version's verified hash into the NIAGARA
 * off-chain registry. Shows inline feedback; the registry is explicitly
 * off-chain (never labelled blockchain-anchored).
 */
export function AnchorRegisterButton({
  saleId,
  version,
}: {
  saleId: string;
  version: number;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<
    ActionResult | undefined,
    FormData
  >(registerInvoiceAnchorAction, undefined);

  useActionFeedback(state, {
    onSuccess: () => router.refresh(),
  });

  return (
    <form action={formAction} className="flex items-center gap-1.5">
      <input type="hidden" name="saleId" value={saleId} />
      <input type="hidden" name="version" value={version} />
      <Button
        type="submit"
        variant="outline"
        size="sm"
        className="h-7 gap-1 px-2 text-[11px]"
        disabled={pending}
      >
        <Anchor className="size-3" />
        {pending ? "Mendaftarkan…" : "Daftarkan hash"}
      </Button>
      {state && !state.ok ? (
        <span className="text-[10.5px] text-rose-600">{state.error}</span>
      ) : null}
    </form>
  );
}
